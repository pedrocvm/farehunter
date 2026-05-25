/**
 * live-search.ts — server-only
 *
 * On-demand live search using ONLY real airline scrapers.
 * NO aggregator APIs (no Travelpayouts, no meta-search caches).
 *
 * Current adapters:
 *   - Ryanair  → European routes (direct airline API scraping)
 *   - TAP      → Portugal↔Brazil + Portugal↔Africa (in progress — needs Playwright)
 *
 * Strategy:
 *   1. Try Ryanair for the requested route
 *   2. Upsert confirmed fares into DB
 *   3. Read back from DB and return as Deal[]
 *
 * SECURITY: No external credentials leave the server.
 */

import { RyanairFareAdapter, WizzairFareAdapter, TapFareAdapter, KiwiFareAdapter } from '@farehunter/adapters'
import { scoreFare }             from '@farehunter/scoring'
import { prisma }                from '@farehunter/db'
import type { NormalizedFareResult } from '@farehunter/adapters'
import { fareResultToDeal }      from '@/lib/db-mapper'
import { getAirportsByCode }     from '@/lib/airport-data'
import type { Deal }             from '@/lib/types'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface LiveSearchInput {
  origin:        string   // IATA e.g. "OPO"
  destination?:  string   // IATA e.g. "STN" — omit for "anywhere"
  departureFrom: string   // YYYY-MM-DD
  departureTo?:  string
  returnFrom?:   string
  returnTo?:     string
}

export interface LiveSearchResult {
  deals:       Deal[]
  liveCount:   number   // fares confirmed/upserted
  fromCache:   boolean  // true = no live adapter could serve this route
  origins:     string[] // airports actually searched
  /** When no live data exists for a route, explains why */
  noDataReason?: 'route_not_served' | 'adapter_unavailable'
}

// ─── Ryanair routes ────────────────────────────────────────────────────────────
// Ryanair only operates short/medium haul within Europe.
// Rather than querying for every route and getting an empty response,
// we skip Ryanair entirely for routes that are clearly outside their network.
// Brazil, North Africa intercontinental etc. → Ryanair never flies these.

const LONG_HAUL_DESTINATIONS = new Set([
  // Brazil
  'GRU','GIG','BSB','SSA','FOR','REC','BEL','NAT','POA','CWB','CGH','VCP','CNF','MCZ','MAO',
  // North America
  'JFK','EWR','BOS','MIA','LAX','ORD','ATL','IAD','SFO','SEA','YYZ','YUL',
  // Asia
  'NRT','HND','PEK','PVG','HKG','SIN','BKK','DEL','BOM','DXB','DOH','AUH',
  // Sub-Saharan Africa / Indian Ocean
  'JNB','CPT','NBO','ACC','ABJ','DKR','LAD','LUN',
  // Caribbean / Central/South America
  'CUN','BOG','LIM','SCL','EZE','MVD','ASU','PTY','SDQ',
  // Australia / Pacific
  'SYD','MEL','AKL',
])

function isLongHaul(destination: string): boolean {
  return LONG_HAUL_DESTINATIONS.has(destination.toUpperCase())
}

// ─── DB helpers ───────────────────────────────────────────────────────────────

async function ensureAirlines(codes: string[]): Promise<void> {
  await Promise.all(
    codes.map((code) =>
      prisma.airline.upsert({
        where:  { iataCode: code },
        update: {},
        create: { iataCode: code, name: code, isActive: true },
      }).catch(() => null),
    ),
  )
}

async function ensureRoute(origin: string, destination: string): Promise<string | null> {
  for (const code of [origin, destination]) {
    if (!code) continue
    await prisma.airport.upsert({
      where:  { iataCode: code },
      update: {},
      create: { iataCode: code, name: code, city: code, country: '', countryCode: '', timezone: 'UTC' },
    }).catch(() => null)
  }
  const route = await prisma.route.upsert({
    where:  { originCode_destinationCode: { originCode: origin, destinationCode: destination } },
    update: {},
    create: { originCode: origin, destinationCode: destination, priority: 1, isActive: true },
  }).catch(() => null)
  return route?.id ?? null
}

async function getHistoricalContext(routeId: string, departureDate: string) {
  const month = departureDate.slice(0, 7)
  const rows = await prisma.priceHistory.findMany({
    where:  { routeId, departureMonth: month },
    select: { price: true },
  }).catch(() => [])
  if (rows.length === 0) return { historicalAvg: null, historicalCount: 0 }
  const avg = rows.reduce((s, r) => s + Number(r.price), 0) / rows.length
  return { historicalAvg: avg, historicalCount: rows.length }
}

async function upsertFares(fares: NormalizedFareResult[]): Promise<number> {
  if (fares.length === 0) return 0

  // Ensure all airlines exist BEFORE inserting fares (FK constraint)
  const airlineCodes = [...new Set(fares.map((f) => f.airlineCode))]
  await ensureAirlines(airlineCodes)

  const byDir = new Map<string, NormalizedFareResult[]>()
  for (const fare of fares) {
    const key = `${fare.routeOrigin}:${fare.routeDestination}`
    const bucket = byDir.get(key) ?? []
    bucket.push(fare)
    byDir.set(key, bucket)
  }

  let upserted = 0

  for (const [dirKey, dirFares] of byDir) {
    const [fareOrigin, fareDestination] = dirKey.split(':') as [string, string]
    const routeId = await ensureRoute(fareOrigin, fareDestination)
    if (!routeId) continue

    for (const fare of dirFares) {
      try {
        const depDate = new Date(fare.departureAt).toISOString().slice(0, 10)
        const ctx     = await getHistoricalContext(routeId, depDate)
        const scores  = scoreFare(fare, ctx)

        await prisma.fareResult.upsert({
          where:  { resultHash: fare.resultHash },
          update: {
            price:            fare.price,
            currency:         fare.currency,
            status:           fare.status,
            deeplink:         fare.deeplink ?? null,
            fetchedAt:        new Date(fare.fetchedAt),
            expiresAt:        fare.expiresAt ? new Date(fare.expiresAt) : null,
            opportunityScore: scores.opportunityScore,
            confidenceScore:  scores.confidenceScore,
            expiryRiskScore:  scores.expiryRiskScore,
            travelFriction:   scores.travelFriction,
            updatedAt:        new Date(),
          },
          create: {
            routeId,
            airlineCode:      fare.airlineCode,
            cabinClass:       fare.cabinClass,
            tripType:         fare.tripType,
            departureAt:      new Date(fare.departureAt),
            returnAt:         fare.returnAt ? new Date(fare.returnAt) : null,
            durationMinutes:  fare.durationMinutes ?? null,
            stops:            fare.stops,
            price:            fare.price,
            currency:         fare.currency,
            deeplink:         fare.deeplink ?? null,
            status:           fare.status,
            alertLevel:       scores.alertLevel,
            opportunityScore: scores.opportunityScore,
            confidenceScore:  scores.confidenceScore,
            expiryRiskScore:  scores.expiryRiskScore,
            travelFriction:   scores.travelFriction,
            resultHash:       fare.resultHash,
            source:           fare.source,
            fetchedAt:        new Date(fare.fetchedAt),
            expiresAt:        fare.expiresAt ? new Date(fare.expiresAt) : null,
          },
        })

        await prisma.priceHistory.create({
          data: { routeId, price: fare.price, currency: fare.currency, departureMonth: depDate.slice(0, 7), recordedAt: new Date() },
        }).catch(() => null)

        upserted++
      } catch (err) {
        console.error('[live-search] upsertFare failed:', err, { resultHash: fare.resultHash })
      }
    }
  }

  return upserted
}

// ─── Month helpers ────────────────────────────────────────────────────────────

function buildMonthsToSearch(departureFrom: string, departureTo?: string): string[] {
  const from = departureFrom
  const to   = departureTo ?? departureFrom

  const months = new Set<string>()
  const start  = new Date(from.slice(0, 7) + '-01')
  const end    = new Date(to.slice(0, 7)   + '-01')
  while (start <= end) {
    months.add(start.toISOString().slice(0, 7))
    start.setUTCMonth(start.getUTCMonth() + 1)
  }

  // Also scan the month before and two months after
  const expand = (iso: string, delta: number) => {
    const d = new Date(iso.slice(0, 7) + '-01')
    d.setUTCMonth(d.getUTCMonth() + delta)
    return d.toISOString().slice(0, 7)
  }
  months.add(expand(from, -1))
  months.add(expand(to,   +1))
  months.add(expand(to,   +2))

  // Remove past months
  const nowYM = new Date().toISOString().slice(0, 7)
  for (const m of months) { if (m < nowYM) months.delete(m) }

  return [...months].sort()
}

// ─── Main export ──────────────────────────────────────────────────────────────

export async function liveSearch(input: LiveSearchInput): Promise<LiveSearchResult> {
  const { origin, destination = '' } = input

  // ── Long-haul routes (Brazil / Africa / Americas) — TAP first, Kiwi fallback ─
  if (destination && isLongHaul(destination)) {
    const tap  = new TapFareAdapter({})
    const kiwi = KiwiFareAdapter.fromEnv()

    // TAP serves direct: LIS↔long-haul. For OPO origin we also probe LIS (gateway).
    const tapOrigins = origin === 'OPO' ? ['OPO', 'LIS'] : [origin]
    const allFares: NormalizedFareResult[] = []

    for (const tapOrigin of tapOrigins) {
      const tapFares = await tap.search({
        origin: tapOrigin,
        destination,
        departureDate:  input.departureFrom,
        ...(input.returnFrom && { returnDate: input.returnFrom }),
        cabinClass: 'ECONOMY',
        passengers: { adults: 1, children: 0, infants: 0 },
      }).catch(() => [] as NormalizedFareResult[])
      allFares.push(...tapFares)
    }

    // Optional Kiwi fallback (only runs if KIWI_API_KEY exists)
    if (kiwi) {
      const kiwiFares = await kiwi.search({
        origin,
        destination,
        departureDate:  input.departureFrom,
        ...(input.returnFrom && { returnDate: input.returnFrom }),
        cabinClass: 'ECONOMY',
        passengers: { adults: 1, children: 0, infants: 0 },
      }).catch(() => [] as NormalizedFareResult[])
      allFares.push(...kiwiFares)
    }

    // Dedup by resultHash
    const seen = new Set<string>()
    const unique = allFares.filter((f) => {
      if (seen.has(f.resultHash)) return false
      seen.add(f.resultHash)
      return true
    })
    const upserted = await upsertFares(unique)

    const allOriginCodes = [origin, ...(origin === 'OPO' ? ['LIS'] : [])]
    const dbFares = await prisma.fareResult.findMany({
      where: {
        status:   { in: ['VERIFIED', 'CANDIDATE', 'STALE'] },
        currency: 'EUR',
        route: { OR: allOriginCodes.map((o) => ({ originCode: o, destinationCode: destination })) },
      },
      include: { route: true, airline: true },
      orderBy: { price: 'asc' },
      take:    100,
    }).catch(() => [])

    const airports = await getAirportsByCode([...new Set([...allOriginCodes, destination])]).catch(() => new Map())
    const deals    = dbFares.map((f) => fareResultToDeal(f, airports))

    if (deals.length === 0) {
      return { deals: [], liveCount: 0, fromCache: true, origins: [], noDataReason: 'route_not_served' }
    }
    return { deals, liveCount: upserted, fromCache: false, origins: allOriginCodes }
  }

  // ── European / short-haul routes: try Ryanair + Wizz in parallel ────────────
  const ryanair = new RyanairFareAdapter({ calendarMonths: 2, requestDelayMs: 400 })
  const wizz    = new WizzairFareAdapter({})

  const months = buildMonthsToSearch(input.departureFrom, input.departureTo)

  const allFares: NormalizedFareResult[] = []
  const searchedOrigins: string[] = []

  // Search primary origin against both adapters per month
  for (const month of months) {
    const [ryFares, wzFares] = await Promise.all([
      ryanair.search({ origin, destination: destination || '', departureDate: month + '-01', cabinClass: 'ECONOMY', passengers: { adults: 1, children: 0, infants: 0 } }).catch(() => []),
      wizz.search({    origin, destination: destination || '', departureDate: month + '-01', cabinClass: 'ECONOMY', passengers: { adults: 1, children: 0, infants: 0 } }).catch(() => []),
    ])
    if (ryFares.length > 0) allFares.push(...ryFares)
    if (wzFares.length > 0) allFares.push(...wzFares)
  }

  if (allFares.length > 0) searchedOrigins.push(origin)

  // Deduplicate by resultHash
  const seen   = new Set<string>()
  const unique = allFares.filter((f) => {
    if (seen.has(f.resultHash)) return false
    seen.add(f.resultHash)
    return true
  })

  const totalUpserted = await upsertFares(unique)

  // Read back from DB
  const dbFares = await prisma.fareResult.findMany({
    where: {
      status:   { in: ['ACTIVE', 'UNVERIFIED'] },
      currency: 'EUR',
      route: destination
        ? { originCode: origin, destinationCode: destination }
        : { originCode: origin },
    },
    include: { route: true, airline: true },
    orderBy: { price: 'asc' },
    take:    200,
  }).catch(() => [])

  const codes = new Set<string>()
  for (const f of dbFares) {
    codes.add(f.route.originCode)
    codes.add(f.route.destinationCode)
  }
  const airports = await getAirportsByCode([...codes]).catch(() => new Map())
  const deals    = dbFares.map((f) => fareResultToDeal(f, airports))

  return {
    deals,
    liveCount:  totalUpserted,
    fromCache:  searchedOrigins.length === 0,
    origins:    searchedOrigins,
  }
}
