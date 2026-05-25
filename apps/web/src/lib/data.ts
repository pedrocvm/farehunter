/**
 * Primary data-access layer for server components.
 * All reads go through Prisma (db-data.ts) — no mock fallbacks.
 */

import { getDealsFromDb, getRoundTripDealsFromDb, getDealFromDb } from '@/lib/db-data'
import type { Deal } from '@/lib/types'

export type { Deal }

/**
 * Returns the best round-trip deals (outbound + return combined price).
 * Default homepage view — one card per route pair, combined price.
 */
export async function getRoundTripDeals(): Promise<Deal[]> {
  return getRoundTripDealsFromDb()
}

/**
 * Returns individual one-way ACTIVE fares ordered by opportunityScore desc.
 * Used when the ONE_WAY filter is active on the homepage.
 */
export async function getOneWayDeals(): Promise<Deal[]> {
  // No status filter — getDealsFromDb defaults to ACTIVE + UNVERIFIED
  const { data } = await getDealsFromDb()
  return data
}

/**
 * Returns a single deal by ID, or null if not found.
 * Used by the /deals/[id] server component.
 */
export async function getDealById(id: string): Promise<Deal | null> {
  return getDealFromDb(id)
}
