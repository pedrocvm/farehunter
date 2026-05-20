/**
 * GET /api/alerts/evaluate
 *
 * Evaluates all active deals against the demo user's watchlists and price
 * targets, returning the matched alert payloads.
 *
 * Deduplication: for each matched payload the handler checks whether a
 * NotificationEvent with the same dedupeHash already exists in the database.
 * Duplicates are still included in the response (so callers can inspect them)
 * but are flagged with `isDuplicate: true` and counted in `skipped`.
 *
 * ─── Query params ────────────────────────────────────────────────────────────
 * limit?    number   Max deals to evaluate (default 50, max 100)
 * offset?   number   Pagination offset (default 0)
 *
 * ─── Response (200) ─────────────────────────────────────────────────────────
 * {
 *   data: Array<{
 *     payload:     AlertPayload
 *     isDuplicate: boolean   // true if dedupeHash found in NotificationEvent
 *   }>
 *   total:   number   // total active deals evaluated
 *   matched: number   // deals that matched at least one criterion
 *   skipped: number   // payloads flagged as duplicates
 * }
 */

import { NextResponse }  from 'next/server'
import { z }             from 'zod'
import { prisma }        from '@farehunter/db'
import { getDemoUserId, getWatchlistsFromDb, getPriceTargetsFromDb } from '@/lib/watchlist-db'
import { getDealsFromDb } from '@/lib/db-data'
import { getWatchlists }  from '@/lib/watchlist-data'
import { getPriceTargets } from '@/lib/price-target-data'
import { MOCK_FARES }     from '@/lib/data-mock'
import { evaluateDeal }   from '@/lib/alert-engine'
import type { AlertPayload } from '@/lib/alert-engine'

// ─── Query param schema ───────────────────────────────────────────────────────

const querySchema = z.object({
  limit:  z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
})

// ─── Dedup check ──────────────────────────────────────────────────────────────

/**
 * Given a set of dedupeHash values, returns the subset that already exist
 * in NotificationEvent (meaning an alert was previously sent/queued).
 *
 * Falls back to an empty Set when DATABASE_URL is not configured.
 */
async function fetchExistingHashes(hashes: string[]): Promise<Set<string>> {
  if (!process.env['DATABASE_URL'] || hashes.length === 0) return new Set()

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
  const hasDb  = Boolean(process.env['DATABASE_URL'])
  const userId = hasDb ? await getDemoUserId() : null

  // ── Load deals ────────────────────────────────────────────────────────────

  const deals = hasDb
    ? (await getDealsFromDb({ status: 'ACTIVE', limit, offset })).data
    : MOCK_FARES.slice(offset, offset + limit)

  const totalEvaluated = deals.length

  // ── Load user criteria ────────────────────────────────────────────────────

  const [watchlists, priceTargets] = await Promise.all([
    userId ? getWatchlistsFromDb(userId) : getWatchlists(),
    userId ? getPriceTargetsFromDb(userId) : getPriceTargets(),
  ])

  // ── Evaluate all deals ────────────────────────────────────────────────────

  const uid = userId ?? 'demo'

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
