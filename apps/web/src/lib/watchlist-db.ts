/**
 * Server-only Prisma data layer for watchlists and price targets.
 *
 * Imported exclusively by server components (page.tsx files).
 * Do NOT import this from client components — it uses Node.js APIs
 * (Prisma client) that cannot run in the browser bundle.
 *
 * All functions require a userId. Before auth is implemented, callers
 * pass DEMO_USER_ID obtained from getDemoUserId().
 */

import { prisma } from '@farehunter/db'
import type { CabinClass } from '@farehunter/db'
import type { Watchlist } from '@/lib/watchlist-data'
import type { PriceTarget } from '@/lib/price-target-data'

// ─── Shared label maps ────────────────────────────────────────────────────────

export const CABIN_CLASS_LABEL: Record<CabinClass, string> = {
  ECONOMY:         'Economy',
  PREMIUM_ECONOMY: 'Premium Economy',
  BUSINESS:        'Business',
  FIRST:           'First',
}

export const CABIN_CLASS_DB: Record<string, CabinClass> = {
  'Economy':         'ECONOMY',
  'Premium Economy': 'PREMIUM_ECONOMY',
  'Business':        'BUSINESS',
  'First':           'FIRST',
}

// ─── Demo user helper (pre-auth) ──────────────────────────────────────────────

const DEMO_EMAIL = 'pedro@farehunter.local'

export async function getDemoUserId(): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { email: DEMO_EMAIL } })
  return user?.id ?? null
}

// ─── Watchlists ───────────────────────────────────────────────────────────────

export function mapWatchlistRow(
  row: Awaited<ReturnType<typeof prisma.watchlist.findMany>>[number],
  matchCount = 0,
): Watchlist {
  return {
    id:          row.id,
    name:        row.name,
    origin:      row.originCode      ?? '',
    destination: row.destinationCode ?? '',
    currency:    row.currency,
    status:      row.isActive ? 'ACTIVE' : 'INACTIVE',
    createdAt:   row.createdAt.toISOString(),
    matchCount,
    ...(row.maxPrice  != null && { maxPrice:  Number(row.maxPrice)             }),
    ...(row.cabinClass != null && { cabinClass: CABIN_CLASS_LABEL[row.cabinClass] }),
  }
}

/**
 * Returns all watchlists for a user, with a live matchCount from fare_results.
 */
export async function getWatchlistsFromDb(userId: string): Promise<Watchlist[]> {
  const rows = await prisma.watchlist.findMany({
    where:   { userId },
    orderBy: { createdAt: 'desc' },
  })

  // Compute matchCount per watchlist: active fares on the same route within maxPrice
  const withCounts = await Promise.all(
    rows.map(async (row) => {
      if (!row.originCode || !row.destinationCode) return mapWatchlistRow(row, 0)

      const matchCount = await prisma.fareResult.count({
        where: {
          status: 'ACTIVE',
          route:  { originCode: row.originCode, destinationCode: row.destinationCode },
          ...(row.maxPrice != null && { price: { lte: row.maxPrice } }),
        },
      })

      return mapWatchlistRow(row, matchCount)
    }),
  )

  return withCounts
}

// ─── Price targets ────────────────────────────────────────────────────────────

export function mapPriceTargetRow(
  row: Awaited<ReturnType<typeof prisma.priceTarget.findMany>>[number],
  lowestFound?: number,
): PriceTarget {
  return {
    id:          row.id,
    origin:      row.originCode,
    destination: row.destinationCode,
    targetPrice: Number(row.maxPrice),  // DB.maxPrice === frontend.targetPrice
    currency:    row.currency,
    createdAt:   row.createdAt.toISOString(),
    ...(lowestFound != null && { lowestFound }),
    cabinClass: CABIN_CLASS_LABEL[row.cabinClass],
  }
}

/**
 * Returns all price targets for a user, with the lowest active fare found so far.
 */
export async function getPriceTargetsFromDb(userId: string): Promise<PriceTarget[]> {
  const rows = await prisma.priceTarget.findMany({
    where:   { userId },
    orderBy: { createdAt: 'desc' },
  })

  const withLowest = await Promise.all(
    rows.map(async (row) => {
      // Find the current lowest active fare on the same route
      const lowest = await prisma.fareResult.findFirst({
        where: {
          status: 'ACTIVE',
          route:  { originCode: row.originCode, destinationCode: row.destinationCode },
          cabinClass: row.cabinClass,
        },
        orderBy: { price: 'asc' },
        select:  { price: true },
      })

      return mapPriceTargetRow(row, lowest ? Number(lowest.price) : undefined)
    }),
  )

  return withLowest
}
