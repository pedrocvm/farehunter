/**
 * Database-backed data access for deals.
 *
 * Used by:
 *  - Server components (via data.ts) when DATABASE_URL is available
 *  - API route handlers (GET /api/deals, GET /api/deals/[id])
 *
 * All functions return typed Deal objects via the db-mapper so callers
 * never touch Prisma types directly.
 */

import { prisma } from '@farehunter/db'
import type { Prisma, FareStatus } from '@farehunter/db'
import { fareResultToDeal } from '@/lib/db-mapper'
import { getAirportsByCode } from '@/lib/airport-data'
import type { Deal } from '@/lib/types'

// ─── Filter contract ──────────────────────────────────────────────────────────

export type DealFilters = {
  origin?:        string      // IATA code, exact match
  origins?:       string[]    // multiple origins (OR)
  destination?:   string      // IATA code, exact match
  departureFrom?: string      // YYYY-MM-DD inclusive lower bound for departureAt
  departureTo?:   string      // YYYY-MM-DD inclusive upper bound for departureAt
  returnFrom?:    string      // YYYY-MM-DD inclusive lower bound for returnAt
  returnTo?:      string      // YYYY-MM-DD inclusive upper bound for returnAt
  maxPrice?:      number      // inclusive upper bound
  status?:        FareStatus  // enum exact match
  minScore?:      number      // opportunityScore >= minScore
  limit?:         number      // default 10_000
  offset?:        number      // default 0
}

export type DealsPage = {
  data:   Deal[]
  total:  number
  limit:  number
  offset: number
}

// ─── Prisma eager-load shape ──────────────────────────────────────────────────

const INCLUDE = { route: true, airline: true } as const

// ─── Query helpers ────────────────────────────────────────────────────────────

function buildWhere(filters: DealFilters): Prisma.FareResultWhereInput {
  const routeWhere: Prisma.RouteWhereInput = {}

  if (filters.origins && filters.origins.length > 0) {
    routeWhere.originCode = { in: filters.origins }
  } else if (filters.origin) {
    routeWhere.originCode = filters.origin
  }

  if (filters.destination) routeWhere.destinationCode = filters.destination

  // Date range helpers — interpret YYYY-MM-DD strings as UTC day boundaries
  const departureCond: Prisma.DateTimeFilter | undefined =
    (filters.departureFrom || filters.departureTo)
      ? {
          ...(filters.departureFrom && { gte: new Date(filters.departureFrom + 'T00:00:00.000Z') }),
          ...(filters.departureTo   && { lte: new Date(filters.departureTo   + 'T23:59:59.999Z') }),
        }
      : undefined

  const returnCond: Prisma.DateTimeNullableFilter | undefined =
    (filters.returnFrom || filters.returnTo)
      ? {
          ...(filters.returnFrom && { gte: new Date(filters.returnFrom + 'T00:00:00.000Z') }),
          ...(filters.returnTo   && { lte: new Date(filters.returnTo   + 'T23:59:59.999Z') }),
        }
      : undefined

  return {
    ...(Object.keys(routeWhere).length > 0 && { route: routeWhere }),
    ...(departureCond  && { departureAt: departureCond }),
    ...(returnCond     && { returnAt:    returnCond }),
    ...(filters.maxPrice != null && { price: { lte: filters.maxPrice } }),
    // Default: show both ACTIVE (verified) and UNVERIFIED (aggregator cached) fares.
    // Callers can override by passing an explicit status filter.
    ...(filters.status
      ? { status: filters.status }
      : { status: { in: ['VERIFIED', 'CANDIDATE', 'STALE'] as FareStatus[] } }),
    ...(filters.minScore != null   && { opportunityScore: { gte: filters.minScore } }),
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Returns a paginated list of deals matching the provided filters.
 * Results are ordered by opportunityScore desc, then price asc.
 */
export async function getDealsFromDb(filters: DealFilters = {}): Promise<DealsPage> {
  const limit  = filters.limit  ?? 10_000   // high default — client handles pagination
  const offset = filters.offset ?? 0
  const where  = buildWhere(filters)

  // Prefer scored deals first; within same score tier order by price.
  // nulls: 'last' ensures unscored fares don't crowd out scored ones.
  const [fares, total] = await prisma.$transaction([
    prisma.fareResult.findMany({
      where,
      include: INCLUDE,
      orderBy: [
        { opportunityScore: { sort: 'desc', nulls: 'last' } },
        { price: 'asc' },
      ],
      take:   limit,
      skip:   offset,
    }),
    prisma.fareResult.count({ where }),
  ])

  // Resolve airport city names in one batch call
  const codes = Array.from(
    new Set(fares.flatMap((f) => [f.route.originCode, f.route.destinationCode])),
  )
  const airports = await getAirportsByCode(codes).catch(() => new Map())

  return {
    data:   fares.map((f) => fareResultToDeal(f, airports)),
    total,
    limit,
    offset,
  }
}

/**
 * Returns a single deal by its cuid id, or null if not found.
 */
// ─── Round-trip pairing ───────────────────────────────────────────────────────

const MIN_TRIP_NIGHTS = 2    // return must be at least 2 nights after departure
const MAX_TRIP_NIGHTS = 30   // return must be at most 30 nights after departure

/**
 * Returns the best round-trip deals available.
 *
 * Strategy:
 *   1. Include ROUND_TRIP fares directly (e.g. from Travelpayouts — they already
 *      have outbound + return in one record, combined price included).
 *   2. Pair ONE_WAY fares A→B + B→A (Ryanair model — each leg sold separately).
 *      Only EUR fares are paired to avoid cross-currency price mixing.
 *
 * Statuses included: VERIFIED + CANDIDATE + STALE (lifecycle).
 * EXPIRED / INCONSISTENT are filtered out at the UI level.
 */
export interface RoundTripFilters {
  origin?:        string
  destination?:   string
  departureFrom?: string   // YYYY-MM-DD — outbound departureAt lower bound
  departureTo?:   string   // YYYY-MM-DD — outbound departureAt upper bound
  returnFrom?:    string   // YYYY-MM-DD — return-leg departure lower bound
  returnTo?:      string   // YYYY-MM-DD — return-leg departure upper bound
  maxPrice?:      number
}

export async function getRoundTripDealsFromDb(filters: RoundTripFilters = {}): Promise<Deal[]> {
  // Collect airport codes for batch name resolution (built lazily below)
  const codes = new Set<string>()
  const roundTrips: Deal[] = []

  const baseWhere = { status: { in: ['VERIFIED', 'CANDIDATE', 'STALE'] as FareStatus[] }, currency: 'EUR' }

  // Outbound-leg constraints (used for both directRT and the outbound side of the pair)
  const outboundDateWhere: Prisma.FareResultWhereInput = {}
  if (filters.departureFrom) outboundDateWhere.departureAt = { ...(outboundDateWhere.departureAt as object ?? {}), gte: new Date(filters.departureFrom) }
  if (filters.departureTo)   outboundDateWhere.departureAt = { ...(outboundDateWhere.departureAt as object ?? {}), lte: new Date(filters.departureTo + 'T23:59:59Z') }
  if (filters.maxPrice != null) outboundDateWhere.price    = { lte: filters.maxPrice }

  // Return-leg constraints (apply only to the B→A leg of paired fares)
  const returnLegDateWhere: Prisma.FareResultWhereInput = {}
  if (filters.returnFrom) returnLegDateWhere.departureAt = { ...(returnLegDateWhere.departureAt as object ?? {}), gte: new Date(filters.returnFrom) }
  if (filters.returnTo)   returnLegDateWhere.departureAt = { ...(returnLegDateWhere.departureAt as object ?? {}), lte: new Date(filters.returnTo + 'T23:59:59Z') }

  const routeOutbound: Prisma.RouteWhereInput = {}
  if (filters.origin)      routeOutbound.originCode      = filters.origin
  if (filters.destination) routeOutbound.destinationCode = filters.destination

  // ── 1. Direct ROUND_TRIP fares (kept for future aggregators) ────────────────
  const directRT = await prisma.fareResult.findMany({
    where:   {
      ...baseWhere,
      tripType: 'ROUND_TRIP',
      ...outboundDateWhere,
      ...(Object.keys(routeOutbound).length ? { route: routeOutbound } : {}),
    },
    include: INCLUDE,
    orderBy: { price: 'asc' },
  }).catch(() => [])

  for (const f of directRT) {
    codes.add(f.route.originCode)
    codes.add(f.route.destinationCode)
  }

  // ── 2. ONE_WAY fares to pair (Ryanair sells each leg separately) ────────────
  //   We need BOTH legs: A→B and B→A. Outbound respects departureFrom/To;
  //   return leg respects returnFrom/To. So we query each direction separately.
  const outboundFares = await prisma.fareResult.findMany({
    where: {
      ...baseWhere,
      tripType: 'ONE_WAY',
      ...outboundDateWhere,
      ...(Object.keys(routeOutbound).length ? { route: routeOutbound } : {}),
    },
    include: INCLUDE,
    orderBy: { price: 'asc' },
  }).catch(() => [])

  // For each outbound A→B we need the matching B→A return leg.
  // If origin/destination filters were provided, swap them for the return query.
  const routeReturn: Prisma.RouteWhereInput = {}
  if (filters.destination) routeReturn.originCode      = filters.destination
  if (filters.origin)      routeReturn.destinationCode = filters.origin

  const returnFares = await prisma.fareResult.findMany({
    where: {
      ...baseWhere,
      tripType: 'ONE_WAY',
      ...returnLegDateWhere,
      ...(Object.keys(routeReturn).length ? { route: routeReturn } : {}),
    },
    include: INCLUDE,
    orderBy: { price: 'asc' },
  }).catch(() => [])

  // Merge outbound + return into the same flat list so the pairing loop below
  // (which keys by route direction) finds both halves.
  const onewayFares = [...outboundFares, ...returnFares]

  for (const f of onewayFares) {
    codes.add(f.route.originCode)
    codes.add(f.route.destinationCode)
  }

  const airports = await getAirportsByCode([...codes]).catch(() => new Map())

  // Include direct round trips as-is
  for (const f of directRT) {
    roundTrips.push(fareResultToDeal(f, airports))
  }

  // Group one-way fares by direction "OPO:BCN"
  const byDir = new Map<string, typeof onewayFares>()
  for (const f of onewayFares) {
    const key = `${f.route.originCode}:${f.route.destinationCode}`
    const bucket = byDir.get(key) ?? []
    bucket.push(f)
    byDir.set(key, bucket)
  }

  // Pair A→B + B→A into virtual round trips
  const processed = new Set<string>()

  for (const [dirKey, outbounds] of byDir) {
    const [o, d] = dirKey.split(':') as [string, string]
    const reverseKey = `${d}:${o}`
    if (processed.has(reverseKey)) continue
    processed.add(dirKey)

    const returns = byDir.get(reverseKey)
    if (!returns || returns.length === 0) continue

    let bestOutbound:  typeof onewayFares[0] | null = null
    let bestReturn:    typeof onewayFares[0] | null = null
    let bestTotal = Infinity

    for (const out of outbounds) {
      const depTs = out.departureAt.getTime()
      const minRet = depTs + MIN_TRIP_NIGHTS * 86_400_000
      const maxRet = depTs + MAX_TRIP_NIGHTS * 86_400_000

      for (const ret of returns) {
        const retTs = ret.departureAt.getTime()
        if (retTs < minRet || retTs > maxRet) continue
        const total = Number(out.price) + Number(ret.price)
        if (total < bestTotal) {
          bestTotal    = total
          bestOutbound = out
          bestReturn   = ret
        }
      }
    }

    if (!bestOutbound || !bestReturn) continue

    const outDeal = fareResultToDeal(bestOutbound, airports)
    roundTrips.push({
      ...outDeal,
      price:            bestTotal,
      returnAt:         bestReturn.departureAt.toISOString(),
      tripType:         'ROUND_TRIP',
      bookingUrl:       bestOutbound.deeplink ?? outDeal.bookingUrl,
      returnBookingUrl: bestReturn.deeplink ?? undefined,
    })
  }

  // Sort cheapest first
  roundTrips.sort((a, b) => (a.price as number) - (b.price as number))
  return roundTrips
}

export async function getDealFromDb(id: string): Promise<Deal | null> {
  const fare = await prisma.fareResult.findUnique({
    where:   { id },
    include: INCLUDE,
  })

  if (!fare) return null

  const airports = await getAirportsByCode([
    fare.route.originCode,
    fare.route.destinationCode,
  ]).catch(() => new Map())

  return fareResultToDeal(fare, airports)
}
