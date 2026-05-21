/**
 * discover-deals.ts
 *
 * Fetches real fare data from Travelpayouts for multiple origins × months,
 * using the wildcard destination feature of /v1/prices/cheap (no destination
 * parameter = cheapest ticket to every available destination).
 *
 * What it does:
 *   1. For each origin and each month, hits the TP API
 *   2. For every destination returned, upserts: Airport, Route, Airline, FareResult
 *   3. Handles deduplication via resultHash
 *
 * Usage:
 *   pnpm --filter @farehunter/db exec tsx discover-deals.ts
 *
 * Optional env overrides (can be set in .env):
 *   TRAVELPAYOUTS_TOKEN   — API token
 *   DISCOVER_ORIGINS      — comma-separated IATA codes (default: GRU,OPO,LIS,CGH)
 *   DISCOVER_MONTHS       — comma-separated YYYY-MM values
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

const MONTHS  = (process.env['DISCOVER_MONTHS'] ?? [
  '2026-06', '2026-07', '2026-08',
  '2026-09', '2026-10', '2026-11', '2026-12',
].join(',')).split(',').map(s => s.trim())

const CURRENCY = 'usd'
const BASE_URL = 'https://api.travelpayouts.com'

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

// Map from IATA code → { name, city, country, countryCode, timezone, lat?, lon? }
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

type TpTicket = {
  airline:          string
  departure_at:     string
  return_at?:       string
  expires_at?:      string
  price:            number
  flight_number?:   number
  duration?:        number
  duration_to?:     number
  duration_back?:   number
  number_of_changes?: number
}

type TpResponse = {
  success: boolean
  currency: string
  error?:  string
  data:    Record<string, Record<string, TpTicket>>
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

// Fetch one origin × month from TP API
async function fetchDeals(origin: string, month: string): Promise<TpResponse | null> {
  const url = `${BASE_URL}/v1/prices/cheap?origin=${origin}&currency=${CURRENCY}&depart_date=${month}`
  const res = await fetch(url, {
    headers: { 'X-Access-Token': TOKEN! },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    console.warn(`  ⚠ HTTP ${res.status} for ${origin} ${month}`)
    return null
  }
  const json = await res.json() as TpResponse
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

// Get the TP adapter record so we can link fares to a sourceAdapter (optional)
const tpAdapter = await p.sourceAdapter.findUnique({ where: { name: 'travelpayouts' } })

for (const origin of ORIGINS) {
  // Ensure origin airport exists
  await ensureAirport(origin)

  for (const month of MONTHS) {
    process.stdout.write(`  ${origin} ${month} … `)

    const response = await fetchDeals(origin, month)
    if (!response) { console.log('skipped'); continue }

    const currency = response.currency.toUpperCase()
    let monthFares = 0

    for (const [destination, transfersMap] of Object.entries(response.data)) {
      for (const ticket of Object.values(transfersMap)) {
        if (!ticket || typeof ticket.price !== 'number' || ticket.price <= 0) continue

        totalFares++
        monthFares++

        try {
          // Ensure all FK dependencies exist
          await ensureAirport(destination)
          await ensureAirline(ticket.airline)
          const routeId = await ensureRoute(origin, destination)

          const depAt  = toUtc(ticket.departure_at)
          const retAt  = ticket.return_at ? toUtc(ticket.return_at) : null
          const hash   = resultHash(
            origin, destination, ticket.airline,
            depAt.toISOString(), retAt?.toISOString(), ticket.price,
          )

          const tripType   = retAt ? 'ROUND_TRIP' : 'ONE_WAY'
          const stops      = ticket.number_of_changes ?? 0
          const durationMin = ticket.duration_to ?? ticket.duration ?? null
          const expiresAt  = ticket.expires_at ? toUtc(ticket.expires_at) : null

          await p.fareResult.upsert({
            where:  { resultHash: hash },
            update: {
              price:           ticket.price,
              currency,
              status:          'UNVERIFIED',
              expiresAt,
              durationMinutes: durationMin,
              stops,
              updatedAt:       new Date(),
            },
            create: {
              routeId,
              airlineCode:     ticket.airline,
              cabinClass:      'ECONOMY',
              tripType,
              departureAt:     depAt,
              returnAt:        retAt,
              durationMinutes: durationMin,
              stops,
              price:           ticket.price,
              currency,
              status:          'UNVERIFIED',
              alertLevel:      'NORMAL',
              resultHash:      hash,
              source:          'travelpayouts',
              fetchedAt:       new Date(),
              expiresAt,
            },
          })

          totalUpserted++
        } catch (err) {
          totalErrors++
          // Don't log every error — just count them
        }
      }
    }

    console.log(`${monthFares} deals`)

    // Brief pause between requests to avoid hammering the API
    await new Promise(r => setTimeout(r, 300))
  }
}

await p.$disconnect()

console.log(`\n✓ Done.`)
console.log(`  API deals found:  ${totalFares}`)
console.log(`  DB rows upserted: ${totalUpserted}`)
console.log(`  Errors:           ${totalErrors}`)
