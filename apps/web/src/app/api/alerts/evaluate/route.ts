/**
 * GET /api/alerts/evaluate
 *
 * Evaluates all active deals against the demo user's watchlists and price
 * targets, returning the matched alert payloads.
 *
 * ─── Query params ────────────────────────────────────────────────────────────
 * limit?    number   Max deals to evaluate (default 50, max 100)
 * offset?   number   Pagination offset (default 0)
 *
 * ─── Response (200) ─────────────────────────────────────────────────────────
 * {
 *   data: Array<{ payload: AlertPayload, isDuplicate: boolean }>
 *   total:   number
 *   matched: number
 *   skipped: number
 * }
 */

import { NextResponse }  from 'next/server'
import { z }             from 'zod'
import { prisma }        from '@farehunter/db'
import { getDemoUserId, getWatchlistsFromDb, getPriceTargetsFromDb } from '@/lib/watchlist-db'
import { getDealsFromDb } from '@/lib/db-data'
import { evaluateDeal }   from '@/lib/alert-engine'
import type { AlertPayload } from '@/lib/alert-engine'

// ─── Query param schema ───────────────────────────────────────────────────────

const querySchema = z.object({
  limit:  z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
})

// ─── Dedup check ──────────────────────────────────────────────────────────────

async function fetchExistingHashes(hashes: string[]): Promise<Set<string>> {
  if (hashes.length === 0) return new Set()

  const existing = await prisma.notificationEvent.findMany({
    where:  { dedupeHash: { in: hashes } },
    select: { dedupeHash: true },
  })

  return new Set(existing.map((e) => e.dedupeHash).filter(Boolean) as string[])
}

// ─── Handler ──────────────────────────────────────────────────────────────────

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)

  const parsed = querySchema.safeParse({
    limit:  searchParams.get('limit'),
    offset: searchParams.get('offset'),
  })

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code:    'VALIDATION_ERROR',
          message: 'Parâmetros inválidos.',
          fields:  parsed.error.flatten().fieldErrors,
        },
      },
      { status: 422 },
    )
  }

  const { limit, offset } = parsed.data
  const userId = await getDemoUserId()

  // ── Load deals ────────────────────────────────────────────────────────────

  const { data: deals } = await getDealsFromDb({ status: 'ACTIVE', limit, offset })
  const totalEvaluated = deals.length

  // ── Load user criteria ────────────────────────────────────────────────────

  const uid = userId ?? 'demo'

  const [watchlists, priceTargets] = await Promise.all([
    userId ? getWatchlistsFromDb(userId) : Promise.resolve([]),
    userId ? getPriceTargetsFromDb(userId) : Promise.resolve([]),
  ])

  // ── Evaluate all deals ────────────────────────────────────────────────────

  const payloads: AlertPayload[] = deals
    .map((deal) => evaluateDeal(uid, deal, watchlists, priceTargets))
    .filter((p): p is AlertPayload => p !== null)

  // ── Deduplication ─────────────────────────────────────────────────────────

  const hashes      = payloads.map((p) => p.dedupeHash)
  const existingSet = await fetchExistingHashes(hashes)

  const results = payloads.map((payload) => ({
    payload,
    isDuplicate: existingSet.has(payload.dedupeHash),
  }))

  const skipped = results.filter((r) => r.isDuplicate).length

  return NextResponse.json({
    data:    results,
    total:   totalEvaluated,
    matched: payloads.length,
    skipped,
  })
}
