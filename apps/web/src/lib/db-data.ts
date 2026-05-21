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
  origin?:      string      // IATA code, exact match
  destination?: string      // IATA code, exact match
  maxPrice?:    number      // inclusive upper bound
  status?:      FareStatus  // enum exact match
  minScore?:    number      // opportunityScore >= minScore
  limit?:       number      // default 50, max 100
  offset?:      number      // default 0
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
  if (filters.origin)      routeWhere.originCode      = filters.origin
  if (filters.destination) routeWhere.destinationCode = filters.destination

  return {
    ...(Object.keys(routeWhere).length > 0 && { route: routeWhere }),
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
  const limit  = Math.min(filters.limit  ?? 50, 100)
  const offset = filters.offset ?? 0
  const where  = buildWhere(filters)

  const [fares, total] = await prisma.$transaction([
    prisma.fareResult.findMany({
      where,
      include: INCLUDE,
      orderBy: [{ opportunityScore: 'desc' }, { price: 'asc' }],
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
