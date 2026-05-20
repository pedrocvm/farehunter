/**
 * Primary data-access layer for server components.
 *
 * Strategy:
 *  - When DATABASE_URL is defined (staging / production / local with Postgres)
 *    all reads go through Prisma via db-data.ts.
 *  - When DATABASE_URL is absent (CI, quick local preview without Postgres)
 *    the in-memory mock array is returned so the UI still renders correctly.
 *
 * The API route handlers (GET /api/deals, GET /api/deals/[id]) follow the
 * same strategy and share the same MOCK_FARES via data-mock.ts.
 */

import { getDealsFromDb, getDealFromDb } from '@/lib/db-data'
import { MOCK_FARES } from '@/lib/data-mock'
import type { Deal } from '@/lib/types'

export type { Deal }

function hasDatabaseUrl(): boolean {
  return Boolean(process.env['DATABASE_URL'])
}

/**
 * Returns all deals ordered by opportunityScore desc.
 * Used by server components (dashboard, deal list).
 */
export async function getDeals(): Promise<Deal[]> {
  if (!hasDatabaseUrl()) return MOCK_FARES

  try {
    const { data } = await getDealsFromDb()
    return data
  } catch {
    // DB unreachable — fall back to mock so the UI keeps rendering.
    return MOCK_FARES
  }
}

/**
 * Returns a single deal by ID, or null if not found.
 * Used by the /deals/[id] server component.
 */
export async function getDealById(id: string): Promise<Deal | null> {
  if (!hasDatabaseUrl()) {
    return MOCK_FARES.find((d) => d.id === id) ?? null
  }

  try {
    return await getDealFromDb(id)
  } catch {
    return MOCK_FARES.find((d) => d.id === id) ?? null
  }
}
