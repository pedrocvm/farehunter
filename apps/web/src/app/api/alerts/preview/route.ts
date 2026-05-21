/**
 * GET /api/alerts/preview?dealId=<id>
 *
 * Returns the alert payload that would be generated for a given deal,
 * evaluated against the demo user's active watchlists and price targets.
 *
 * If `dealId` is omitted, the first active deal in the database is used.
 *
 * ─── Query params ────────────────────────────────────────────────────────────
 * dealId?   string   CUID of a specific FareResult to preview
 *
 * ─── Response (200) ─────────────────────────────────────────────────────────
 * { data: AlertPayload, matched: boolean }
 *
 * ─── Response (404) ─────────────────────────────────────────────────────────
 * { error: { code: "NOT_FOUND", message: string } }
 */

import { NextResponse } from 'next/server'
import { getDemoUserId, getWatchlistsFromDb, getPriceTargetsFromDb } from '@/lib/watchlist-db'
import { getDealsFromDb, getDealFromDb } from '@/lib/db-data'
import {
  evaluateDeal,
  buildGeneralPayload,
} from '@/lib/alert-engine'
import type { Deal } from '@/lib/types'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const dealId = searchParams.get('dealId')

  const userId = await getDemoUserId()

  // ── Resolve deal ──────────────────────────────────────────────────────────

  let deal: Deal | null = null

  if (dealId) {
    deal = await getDealFromDb(dealId)
  } else {
    const page = await getDealsFromDb({ status: 'ACTIVE', limit: 1 })
    deal = page.data[0] ?? null
  }

  if (!deal) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Oferta não encontrada.' } },
      { status: 404 },
    )
  }

  // ── Resolve user criteria ─────────────────────────────────────────────────

  const uid = userId ?? 'demo'

  const [watchlists, priceTargets] = await Promise.all([
    userId ? getWatchlistsFromDb(userId) : Promise.resolve([]),
    userId ? getPriceTargetsFromDb(userId) : Promise.resolve([]),
  ])

  // ── Evaluate ──────────────────────────────────────────────────────────────

  const payload = evaluateDeal(uid, deal, watchlists, priceTargets)
    ?? buildGeneralPayload(uid, deal)

  const matched = payload.reason !== 'SCORE_HIGH'

  return NextResponse.json({ data: payload, matched })
}
