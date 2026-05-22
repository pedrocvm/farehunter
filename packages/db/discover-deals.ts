/**
 * discover-deals.ts
 *
 * Fetches real fare data from Travelpayouts for multiple origins using two
 * complementary endpoints:
 *
 *   1. /v1/prices/cheap  — cheapest cached fare per (origin, destination,
 *      transfers) combination, for each requested month. Broad coverage, up to
 *      7 days old.
 *
 *   2. /v2/prices/latest — fares found in the last 48h, up to 1000 results per
 *      origin. Much higher volume and fresher — fills in the gaps left by (1).
 *
 * Both endpoints return a `link` field that is stored as `deeplink` in the DB.
 * This is the Aviasales URL for the exact fare and must be used for clickout so
 * that the price shown matches what the user sees on the booking site.
 *
 * What it does:
 *   1. For each origin, calls /v2/prices/latest (limit 1000)
 *   2. For each origin × month, calls /v1/prices/cheap
 *   3. For every fare, upserts: Airport, Route, Airline, FareResult
 *   4. Handles deduplication via resultHash
 *
 * Usage:
 *   pnpm --filter @farehunter/db exec tsx discover-deals.ts
 *
 * Optional env overrides (can be set in .env):
 *   TRAVELPAYOUTS_TOKEN   — API token (required)
 *   DISCOVER_ORIGINS      — comma-separated IATA codes (required)
 *   DISCOVER_MONTHS       — comma-separated YYYY-MM values
 *   SKIP_CHEAP            — set to "1" to skip /v1/prices/cheap (faster, less history)
 *   SKIP_LATEST           — set to "1" to skip /v2/prices/latest
 */

import { config } from 'dotenv'
import { resolve } from 'path'
import { fileURLToPath } from 'url'
import { createHash } from 'crypto'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
// Load from package .env first, then fall back to monorepo root .env
config({ path: resolve(__dirname, '.env') })
config({ path: resolve(__dirname, '../../.env') })

import { PrismaClient } from '@prisma/client'

const p = new PrismaClient()

// ─── Config ───────────────────────────────────────────────────────────────────

const TOKEN  = process.env['TRAVELPAYOUTS_TOKEN']
const MARKER = process.env['TRAVELPAYOUTS_MARKER']

if (!TOKEN) {
  console.error('TRAVELPAYOUTS_TOKEN not set')
  process.exit(1)
}

const ORIGINS_ENV = process.env['DISCOVER_ORIGINS']
if (!ORIGINS_ENV) {
  console.error(
    'DISCOVER_ORIGINS not set.\n' +
    'Set it to a comma-separated list of IATA codes matching your preferred airports.\n' +
    'Example: DISCOVER_ORIGINS=GRU,LIS pnpm --filter @farehunter/db exec tsx discover-deals.ts'
  )
  process.exit(1)
}
const ORIGINS = ORIGINS_ENV.split(',').map(s => s.trim().toUpperCase()).filter(Boolean)

const MONTHS = (process.env['DISCOVER_MONTHS'] ?? [
  '2026-06', '2026-07', '2026-08',
  '2026-09', '2026-10', '2026-11', '2026-12',
].join(',')).split(',').map(s => s.trim())

const SKIP_CHEAP  = process.env['SKIP_CHEAP']  === '1'
const SKIP_LATEST = process.env['SKIP_LATEST'] === '1'

const CURRENCY    = 'usd'
const BASE_URL    = 'https://api.travelpayouts.com'
const AVIASALES_BASE = 'https://www.aviasales.com'

// ─── Airport name map ─────────────────────────────────────────────────────────

type TpAirportData = {
  code:      string
  name:      string
  city_code: string
  country_code: string
  time_zone: string
  coordinates?: { lat: number; lon: number } | null
}

type TpCityData = {
  code: string
  name: string
  country_code: string
}

type AirportMeta = {
  name:        string
  city:        string
  countryCode: string
  timezone:    string
  latitude?:   number
  longitude?:  number
}

let airportMetaMap: Map<string, AirportMeta> | null = null

async function loadAirportMeta(): Promise<Map<string, AirportMeta>> {
  if (airportMetaMap) return airportMetaMap

  console.log('  Loading TP airport metadata…')
  try {
    const [airRes, cityRes] = await Promise.all([
      fetch('https://api.travelpayouts.com/data/en/airports.json', { signal: AbortSignal.timeout(20_000) }),
      fetch('https://api.travelpayouts.com/data/en/cities.json',   { signal: AbortSignal.timeout(20_000) }),
    ])

    const airports = airRes.ok ? (await airRes.json() as TpAirportData[]) : []
    const cities   = cityRes.ok ? (await cityRes.json() as TpCityData[])  : []

    const cityMap = new Map<string, string>()
    for (const c of cities) cityMap.set(c.code, c.name)

    airportMetaMap = new Map()
    for (const a of airports) {
      airportMetaMap.set(a.code, {
        name:        a.name,
        city:        cityMap.get(a.city_code) ?? a.city_code,
        countryCode: a.country_code,
        timezone:    a.time_zone ?? 'UTC',
        latitude:    a.coordinates?.lat,
        longitude:   a.coordinates?.lon,
      })
    }
    console.log(`  ✓ Loaded metadata for ${airportMetaMap.size} airports`)
  } catch (err) {
    console.warn('  ⚠ Could not load airport metadata, stubs will use IATA codes as names')
    airportMetaMap = new Map()
  }

  return airportMetaMap
}

// ─── TP API types ─────────────────────────────────────────────────────────────

/** Shape of a ticket from /v1/prices/cheap */
type TpCheapTicket = {
  airline:            string
  departure_at:       string
  return_at?:         string
  expires_at?:        string
  price:              number
  flight_number?:     number
  duration?:          number
  duration_to?:       number
  duration_back?:     number
  number_of_changes?: number
  /** Relative deep-link — prepend AVIASALES_BASE to get the full URL */
  link?:              string
}

type TpCheapResponse = {
  success: boolean
  currency: string
  error?:  string
  data:    Record<string, Record<string, TpCheapTicket>>
}

/** Shape of a ticket from /v2/prices/latest */
type TpLatestTicket = {
  origin:              string
  destination:         string
  origin_airport:      string
  destination_airport: string
  price:               number
  airline:             string
  flight_number:       string
  departure_at:        string
  return_at:           string | null
  transfers:           number
  return_transfers:    number
  duration:            number
  duration_to:         number
  duration_back:       number
  /** Relative deep-link — prepend AVIASALES_BASE to get the full URL */
  link:                string
  found_at:            string
  expires_at:          string
}

type TpLatestResponse = {
  success: boolean
  data:    TpLatestTicket[]
  currency: string
  error?:  string
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function toUtc(raw: string): Date {
  return new Date(raw)
}

function resultHash(
  origin: string,
  destination: string,
  airlineCode: string,
  departureAt: string,
  returnAt: string | undefined,
  price: number,
): string {
  const parts = [origin, destination, airlineCode, departureAt, returnAt ?? '', String(price), 'travelpayouts']
  return createHash('sha256').update(parts.join('::')).digest('hex').slice(0, 40)
}

function buildDeeplink(link?: string | null): string | null {
  if (!link) return null
  // TP returns relative paths like "/search/OPO1811REC1"
  return link.startsWith('http') ? link : `${AVIASALES_BASE}${link}`
}

// Ensure an airport row exists (uses TP metadata when available)
async function ensureAirport(code: string): Promise<void> {
  const meta = airportMetaMap?.get(code)
  await p.airport.upsert({
    where:  { iataCode: code },
    update: meta
      ? { name: meta.name, city: meta.city, countryCode: meta.countryCode, timezone: meta.timezone,
          ...(meta.latitude  != null && { latitude:  meta.latitude  }),
          ...(meta.longitude != null && { longitude: meta.longitude }),
        }
      : {},
    create: {
      iataCode:    code,
      name:        meta?.name        ?? code,
      city:        meta?.city        ?? code,
      country:     '',
      countryCode: meta?.countryCode ?? '',
      timezone:    meta?.timezone    ?? 'UTC',
      ...(meta?.latitude  != null && { latitude:  meta.latitude  }),
      ...(meta?.longitude != null && { longitude: meta.longitude }),
    },
  })
}

// Ensure an airline row exists
async function ensureAirline(code: string): Promise<void> {
  await p.airline.upsert({
    where:  { iataCode: code },
    update: {},
    create: { iataCode: code, name: code, isActive: true },
  })
}

// Ensure a route row exists and return its id
async function ensureRoute(origin: string, destination: string): Promise<string> {
  const route = await p.route.upsert({
    where:  { originCode_destinationCode: { originCode: origin, destinationCode: destination } },
    update: {},
    create: { originCode: origin, destinationCode: destination, priority: 1 },
  })
  return route.id
}

// Upsert a single fare into the DB
async function upsertFare(
  origin:      string,
  destination: string,
  airlineCode: string,
  tripType:    'ONE_WAY' | 'ROUND_TRIP',
  depAt:       Date,
  retAt:       Date | null,
  price:       number,
  currency:    string,
  stops:       number,
  durationMin: number | null,
  expiresAt:   Date | null,
  deeplink:    string | null,
  fetchedAt:   Date,
): Promise<void> {
  const routeId = await ensureRoute(origin, destination)
  const hash    = resultHash(origin, destination, airlineCode, depAt.toISOString(), retAt?.toISOString(), price)

  await p.fareResult.upsert({
    where:  { resultHash: hash },
    update: {
      price,
      currency,
      status:          'UNVERIFIED',
      expiresAt,
      durationMinutes: durationMin,
      stops,
      // Always refresh the deeplink and fetchedAt so stale rows get the link
      ...(deeplink && { deeplink }),
      fetchedAt,
      updatedAt: new Date(),
    },
    create: {
      routeId,
      airlineCode,
      cabinClass:      'ECONOMY',
      tripType,
      departureAt:     depAt,
      returnAt:        retAt,
      durationMinutes: durationMin,
      stops,
      price,
      currency,
      deeplink,
      status:          'UNVERIFIED',
      alertLevel:      'NORMAL',
      resultHash:      hash,
      source:          'travelpayouts',
      fetchedAt,
      expiresAt,
    },
  })
}

// ─── /v2/prices/latest ────────────────────────────────────────────────────────

async function fetchLatest(origin: string): Promise<TpLatestResponse | null> {
  // period_type=year returns the last year's fares; limit=1000 maximises coverage
  const url = `${BASE_URL}/v2/prices/latest?origin=${origin}&currency=${CURRENCY}&limit=1000&period_type=year`
  const res = await fetch(url, {
    headers: { 'X-Access-Token': TOKEN! },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) {
    console.warn(`  ⚠ /v2/prices/latest HTTP ${res.status} for ${origin}`)
    return null
  }
  const json = await res.json() as TpLatestResponse
  if (json.success === false) {
    console.warn(`  ⚠ /v2/prices/latest API error for ${origin}: ${json.error ?? 'unknown'}`)
    return null
  }
  return json
}

// ─── /v1/prices/cheap ────────────────────────────────────────────────────────

async function fetchCheap(origin: string, month: string): Promise<TpCheapResponse | null> {
  const url = `${BASE_URL}/v1/prices/cheap?origin=${origin}&currency=${CURRENCY}&depart_date=${month}`
  const res = await fetch(url, {
    headers: { 'X-Access-Token': TOKEN! },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    console.warn(`  ⚠ HTTP ${res.status} for ${origin} ${month}`)
    return null
  }
  const json = await res.json() as TpCheapResponse
  if (!json.success) {
    console.warn(`  ⚠ API error for ${origin} ${month}: ${json.error ?? 'unknown'}`)
    return null
  }
  return json
}

// ─── Main ─────────────────────────────────────────────────────────────────────

let totalFares    = 0
let totalUpserted = 0
let totalErrors   = 0

// Pre-load airport name metadata so stubs get real names
await loadAirportMeta()

for (const origin of ORIGINS) {
  await ensureAirport(origin)

  // ── Pass 1: /v2/prices/latest — fresher, higher volume ──────────────────────
  if (!SKIP_LATEST) {
    process.stdout.write(`  ${origin} /v2/latest … `)
    const latest = await fetchLatest(origin)
    if (latest) {
      const currency = latest.currency?.toUpperCase() ?? 'USD'
      let count = 0

      for (const t of latest.data) {
        if (!t || typeof t.price !== 'number' || t.price <= 0) continue
        totalFares++
        count++
        const destination = t.destination_airport ?? t.destination
        try {
          await ensureAirport(destination)
          await ensureAirline(t.airline)

          const depAt     = toUtc(t.departure_at)
          const retAt     = t.return_at ? toUtc(t.return_at) : null
          const expiresAt = t.expires_at ? toUtc(t.expires_at) : null
          const deeplink  = buildDeeplink(t.link)
          const stops     = t.transfers ?? 0
          const durationMin = t.duration_to ?? t.duration ?? null
          const fetchedAt = t.found_at ? toUtc(t.found_at) : new Date()
          const tripType: 'ONE_WAY' | 'ROUND_TRIP' = retAt ? 'ROUND_TRIP' : 'ONE_WAY'

          await upsertFare(origin, destination, t.airline, tripType,
            depAt, retAt, t.price, currency, stops, durationMin, expiresAt, deeplink, fetchedAt)

          totalUpserted++
        } catch {
          totalErrors++
        }
      }
      console.log(`${count} fares`)
    } else {
      console.log('skipped')
    }

    await new Promise(r => setTimeout(r, 400))
  }

  // ── Pass 2: /v1/prices/cheap — per month, older cache but wider date range ──
  if (!SKIP_CHEAP) {
    for (const month of MONTHS) {
      process.stdout.write(`  ${origin} ${month} … `)

      const response = await fetchCheap(origin, month)
      if (!response) { console.log('skipped'); continue }

      const currency = response.currency.toUpperCase()
      let monthFares = 0

      for (const [destination, transfersMap] of Object.entries(response.data)) {
        for (const ticket of Object.values(transfersMap)) {
          if (!ticket || typeof ticket.price !== 'number' || ticket.price <= 0) continue

          totalFares++
          monthFares++

          try {
            await ensureAirport(destination)
            await ensureAirline(ticket.airline)

            const depAt     = toUtc(ticket.departure_at)
            const retAt     = ticket.return_at ? toUtc(ticket.return_at) : null
            const expiresAt = ticket.expires_at ? toUtc(ticket.expires_at) : null
            const deeplink  = buildDeeplink(ticket.link)
            const stops     = ticket.number_of_changes ?? 0
            const durationMin = ticket.duration_to ?? ticket.duration ?? null
            const tripType: 'ONE_WAY' | 'ROUND_TRIP' = retAt ? 'ROUND_TRIP' : 'ONE_WAY'

            await upsertFare(origin, destination, ticket.airline, tripType,
              depAt, retAt, ticket.price, currency, stops, durationMin, expiresAt, deeplink, new Date())

            totalUpserted++
          } catch {
            totalErrors++
          }
        }
      }

      console.log(`${monthFares} deals`)
      await new Promise(r => setTimeout(r, 300))
    }
  }
}

await p.$disconnect()

console.log(`\n✓ Done.`)
console.log(`  API deals found:  ${totalFares}`)
console.log(`  DB rows upserted: ${totalUpserted}`)
console.log(`  Errors:           ${totalErrors}`)
