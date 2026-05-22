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
    ...(filters.status             && { status: filters.status }),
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
