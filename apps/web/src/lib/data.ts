/**
 * Primary data-access layer for server components.
 * All reads go through Prisma (db-data.ts) — no mock fallbacks.
 */

import { getDealsFromDb, getDealFromDb } from '@/lib/db-data'
import type { Deal } from '@/lib/types'

export type { Deal }

/**
 * Returns all deals ordered by opportunityScore desc.
 * Used by server components (dashboard, deal list).
 */
export async function getDeals(): Promise<Deal[]> {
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
