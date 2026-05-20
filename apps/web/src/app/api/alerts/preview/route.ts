/**
 * GET /api/alerts/preview?dealId=<id>
 *
 * Returns the alert payload that would be generated for a given deal,
 * evaluated against the demo user's active watchlists and price targets.
 *
 * If `dealId` is omitted, the first active deal in the database (or the
 * first mock fare) is used — useful for development and UI previews.
 *
 * The response always contains a payload, even when the deal does not match
 * any specific criterion. In that case, reason = "SCORE_HIGH" and the payload
 * is built from the deal's opportunityScore alone.
 *
 * ─── Query params ────────────────────────────────────────────────────────────
 * dealId?   string   CUID of a specific FareResult to preview
 *
 * ─── Response (200) ─────────────────────────────────────────────────────────
 * {
 *   data:    AlertPayload
 *   matched: boolean   // true if a watchlist or price target was matched
 * }
 *
 * ─── Response (404) ─────────────────────────────────────────────────────────
 * { error: { code: "NOT_FOUND", message: string } }
 */

import { NextResponse } from 'next/server'
import { getDemoUserId, getWatchlistsFromDb, getPriceTargetsFromDb } from '@/lib/watchlist-db'
import { getDealsFromDb, getDealFromDb } from '@/lib/db-data'
import { getWatchlists } from '@/lib/watchlist-data'
import { getPriceTargets } from '@/lib/price-target-data'
import { MOCK_FARES } from '@/lib/data-mock'
import {
  evaluateDeal,
  buildGeneralPayload,
} from '@/lib/alert-engine'
import type { Deal } from '@/lib/types'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const dealId = searchParams.get('dealId')

  const hasDb  = Boolean(process.env['DATABASE_URL'])
  const userId = hasDb ? await getDemoUserId() : null

  // ── Resolve deal ──────────────────────────────────────────────────────────

  let deal: Deal | null = null

  if (hasDb) {
    if (dealId) {
      deal = await getDealFromDb(dealId)
    } else {
      const page = await getDealsFromDb({ status: 'ACTIVE', limit: 1 })
      deal = page.data[0] ?? null
    }
  } else {
    // No DB — use mock fares
    deal = dealId
      ? (MOCK_FARES.find((f) => f.id === dealId) ?? null)
      : (MOCK_FARES[0] ?? null)
  }

  if (!deal) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Oferta não encontrada.' } },
      { status: 404 },
    )
  }

  // ── Resolve user criteria ─────────────────────────────────────────────────

  const [watchlists, priceTargets] = await Promise.all([
    userId ? getWatchlistsFromDb(userId) : getWatchlists(),
    userId ? getPriceTargetsFromDb(userId) : getPriceTargets(),
  ])

  // ── Evaluate ──────────────────────────────────────────────────────────────

  const uid     = userId ?? 'demo'
  const payload = evaluateDeal(uid, deal, watchlists, priceTargets)
    ?? buildGeneralPayload(uid, deal)

  const matched = payload.reason !== 'SCORE_HIGH'

  return NextResponse.json({ data: payload, matched })
}
