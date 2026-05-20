/**
 * Alert evaluation engine — pure, side-effect-free functions.
 *
 * Responsibilities:
 *   - Decide whether a Deal matches a Watchlist or PriceTarget
 *   - Compute urgency, reason, and caveats for an alert
 *   - Build the canonical AlertPayload shape consumed by API routes
 *   - Produce a deterministic deduplication hash
 *
 * No Prisma, no fetch, no I/O of any kind. Every function takes plain
 * typed objects and returns plain typed objects — fully unit-testable.
 */

import { createHash } from 'crypto'
import type { Deal } from '@/lib/types'
import type { Watchlist } from '@/lib/watchlist-data'
import type { PriceTarget } from '@/lib/price-target-data'

// ─── Domain types ─────────────────────────────────────────────────────────────

/** Severity level of an alert — drives notification priority and formatting. */
export type AlertUrgency = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'

/**
 * Why this alert was generated.
 *
 * - PRICE_TARGET_REACHED — deal.price ≤ priceTarget.targetPrice
 * - WATCHLIST_MATCH      — deal fits all watchlist criteria (route + optional price/cabin)
 * - SCORE_HIGH           — no specific match, but opportunityScore is strong
 */
export type AlertReason =
  | 'PRICE_TARGET_REACHED'
  | 'WATCHLIST_MATCH'
  | 'SCORE_HIGH'

/**
 * Intermediate match result produced by matchWatchlist / matchPriceTarget.
 * Carries the matching criterion object and computed price deltas.
 */
export type AlertMatch =
  | {
      type: 'watchlist'
      watchlist: Watchlist
      /** deal.price − watchlist.maxPrice (negative = deal is cheaper, good!) */
      savings?:    number
      savingsPct?: number
    }
  | {
      type: 'price_target'
      priceTarget: PriceTarget
      /** deal.price − priceTarget.targetPrice (negative = target reached, good!) */
      savings:    number
      savingsPct: number
    }

/**
 * The canonical alert payload — everything an alert channel (Telegram, email, etc.)
 * needs to render a useful notification. The `deal` field contains route, price,
 * scores and status so no extra DB lookups are needed downstream.
 */
export type AlertPayload = {
  /** Deterministic SHA-256 hash for deduplication (stored in NotificationEvent). */
  dedupeHash: string

  deal:        Deal
  urgency:     AlertUrgency
  reason:      AlertReason
  /** Human-readable Portuguese explanation of why this alert fired. */
  reasonDetail: string
  /** User-visible warnings (unverified price, no baggage, many stops, etc.). */
  caveats: string[]

  // ── Optional match context ──────────────────────────────────────────────────
  matchedWatchlistId?:    string
  matchedPriceTargetId?:  string
  /** targetPrice from the matching PriceTarget, if applicable. */
  targetPrice?:  number
  /** Absolute delta: deal.price − target/maxPrice (negative = cheaper). */
  savings?:      number
  /** Same delta as a percentage of the target/maxPrice. */
  savingsPct?:   number

  generatedAt: string   // ISO 8601
}

// ─── Matching ─────────────────────────────────────────────────────────────────

/**
 * Returns an AlertMatch if `deal` satisfies all criteria on `watchlist`,
 * or null if it does not match (or the watchlist is inactive).
 *
 * Rules:
 *  - Watchlist must be ACTIVE
 *  - Deal must not be EXPIRED
 *  - If watchlist.origin is set, deal.origin must match
 *  - If watchlist.destination is set, deal.destination must match
 *  - If watchlist.cabinClass is set, deal.cabinClass must match
 *  - If watchlist.maxPrice is set AND currencies match, deal.price must ≤ maxPrice
 */
export function matchWatchlist(deal: Deal, watchlist: Watchlist): AlertMatch | null {
  if (watchlist.status !== 'ACTIVE') return null
  if (deal.status === 'EXPIRED')     return null

  // Route: blank origin/destination on a watchlist means "any"
  if (watchlist.origin      && deal.origin      !== watchlist.origin)      return null
  if (watchlist.destination && deal.destination !== watchlist.destination) return null

  // Cabin class
  if (watchlist.cabinClass && deal.cabinClass !== watchlist.cabinClass) return null

  // Price — only enforce if currencies match (prevents EUR vs BRL nonsense)
  const sameCurrency = !watchlist.currency || watchlist.currency === deal.currency
  if (watchlist.maxPrice != null && sameCurrency && deal.price > watchlist.maxPrice) {
    return null
  }

  const savings =
    watchlist.maxPrice != null && sameCurrency
      ? deal.price - watchlist.maxPrice   // negative = cheaper than ceiling
      : undefined

  const savingsPct =
    savings != null && watchlist.maxPrice != null && watchlist.maxPrice > 0
      ? (savings / watchlist.maxPrice) * 100
      : undefined

  return { type: 'watchlist', watchlist, savings, savingsPct }
}

/**
 * Returns an AlertMatch if `deal` satisfies all criteria on `priceTarget`,
 * or null if it does not match.
 *
 * Rules:
 *  - Deal must not be EXPIRED
 *  - deal.origin and deal.destination must match exactly
 *  - If cabinClass is set, deal.cabinClass must match
 *  - If currencies match, deal.price must ≤ targetPrice
 *    (currency mismatch = skip the price check, still match on route)
 */
export function matchPriceTarget(deal: Deal, priceTarget: PriceTarget): AlertMatch | null {
  if (deal.status === 'EXPIRED') return null

  if (deal.origin      !== priceTarget.origin)      return null
  if (deal.destination !== priceTarget.destination) return null

  if (priceTarget.cabinClass && deal.cabinClass !== priceTarget.cabinClass) return null

  const sameCurrency = !priceTarget.currency || priceTarget.currency === deal.currency
  if (sameCurrency && deal.price > priceTarget.targetPrice) return null

  const savings    = deal.price - priceTarget.targetPrice
  const savingsPct = priceTarget.targetPrice > 0
    ? (savings / priceTarget.targetPrice) * 100
    : 0

  return { type: 'price_target', priceTarget, savings, savingsPct }
}

// ─── Urgency ──────────────────────────────────────────────────────────────────

/**
 * Determines alert severity.
 *
 * PriceTarget matches (goal literally reached) are always at least MEDIUM.
 * Urgency escalates with score and savings magnitude.
 *
 * Thresholds:
 *   CRITICAL: score ≥ 90, OR savings ≥ 20% below target
 *   HIGH:     score ≥ 75, OR savings ≥ 10% below target
 *   MEDIUM:   score ≥ 60, OR savings ≥ 5% below target, OR price_target match
 *   LOW:      anything else that still matched
 */
export function computeUrgency(deal: Deal, match: AlertMatch): AlertUrgency {
  const score      = deal.opportunityScore ?? 0
  // savingsPct is negative when deal is cheaper — we want the absolute value
  const savingsAbs = Math.abs(match.savingsPct ?? 0)

  if (score >= 90 || savingsAbs >= 20) return 'CRITICAL'
  if (score >= 75 || savingsAbs >= 10) return 'HIGH'
  if (score >= 60 || savingsAbs >=  5 || match.type === 'price_target') return 'MEDIUM'
  return 'LOW'
}

/** Same scale, but for deals without a specific criterion match (general preview). */
export function computeGeneralUrgency(deal: Deal): AlertUrgency {
  const score = deal.opportunityScore ?? 0
  if (score >= 90) return 'CRITICAL'
  if (score >= 75) return 'HIGH'
  if (score >= 60) return 'MEDIUM'
  return 'LOW'
}

// ─── Caveats ──────────────────────────────────────────────────────────────────

/**
 * Returns user-visible warnings for a deal.
 * Kept in Portuguese to match the app's UI language.
 */
export function buildCaveats(deal: Deal): string[] {
  const caveats: string[] = []

  const statusWarnings: Partial<Record<string, string>> = {
    LOW_CONFIDENCE:  'Disponibilidade incerta — verifique antes de comprar',
    UNVERIFIED:      'Preço ainda não verificado pela equipa',
    NEEDS_REVIEW:    'Requer revisão antes de comprar',
    REVALIDATED:     'Tarifa revalidada — disponibilidade limitada',
    POSSIBLE_ERROR:  'Possível erro de preço — alta chance de cancelamento',
  }

  if (deal.status && statusWarnings[deal.status]) {
    caveats.push(statusWarnings[deal.status]!)
  }

  if (deal.baggage == null || deal.baggage === '') {
    caveats.push('Bagagem não incluída')
  }

  if (deal.stops > 1) {
    caveats.push(`${deal.stops} escalas`)
  }

  if ((deal.confidenceScore ?? 100) < 70) {
    caveats.push('Confiança baixa nesta tarifa')
  }

  return caveats
}

// ─── Reason detail ────────────────────────────────────────────────────────────

function buildReasonDetail(deal: Deal, match: AlertMatch): string {
  const route = `${deal.origin}→${deal.destination}`
  const price = `${deal.currency} ${deal.price.toFixed(0)}`

  if (match.type === 'price_target') {
    const target  = `${deal.currency} ${match.priceTarget.targetPrice.toFixed(0)}`
    const pctText = `${Math.abs(match.savingsPct).toFixed(1)}%`
    return `Meta atingida! ${route} por ${price} — ${pctText} abaixo da meta de ${target}`
  }

  if (match.savings != null && match.watchlist.maxPrice != null) {
    const ceiling = `${deal.currency} ${match.watchlist.maxPrice.toFixed(0)}`
    const pctText = `${Math.abs(match.savingsPct ?? 0).toFixed(1)}%`
    return `${route} por ${price} (${pctText} abaixo do teto de ${ceiling}) — watchlist "${match.watchlist.name}"`
  }

  return `Nova oferta ${route} por ${price} corresponde à watchlist "${match.watchlist.name}"`
}

// ─── Deduplication hash ───────────────────────────────────────────────────────

/**
 * Builds a deterministic 32-char hex string for deduplication.
 *
 * Encodes: userId + dealId + triggerId (watchlist ID, price-target ID, or "general").
 * Stored in NotificationEvent.dedupeHash to prevent re-sending the same alert.
 */
export function buildDedupeHash(userId: string, dealId: string, triggerId: string): string {
  return createHash('sha256')
    .update(`${userId}:${dealId}:${triggerId}`)
    .digest('hex')
    .slice(0, 32)
}

// ─── Payload builders ─────────────────────────────────────────────────────────

/**
 * Builds the full AlertPayload for a deal that matched a specific criterion.
 */
export function buildAlertPayload(
  userId: string,
  deal:   Deal,
  match:  AlertMatch,
): AlertPayload {
  const triggerId =
    match.type === 'price_target' ? match.priceTarget.id : match.watchlist.id

  const reason: AlertReason =
    match.type === 'price_target' ? 'PRICE_TARGET_REACHED' : 'WATCHLIST_MATCH'

  return {
    dedupeHash:  buildDedupeHash(userId, deal.id, triggerId),
    deal,
    urgency:     computeUrgency(deal, match),
    reason,
    reasonDetail: buildReasonDetail(deal, match),
    caveats:     buildCaveats(deal),

    ...(match.type === 'watchlist'    && { matchedWatchlistId:   match.watchlist.id    }),
    ...(match.type === 'price_target' && { matchedPriceTargetId: match.priceTarget.id  }),
    ...(match.type === 'price_target' && { targetPrice:          match.priceTarget.targetPrice }),
    ...(match.savings    != null && { savings:    match.savings    }),
    ...(match.savingsPct != null && { savingsPct: match.savingsPct }),

    generatedAt: new Date().toISOString(),
  }
}

/**
 * Builds a general AlertPayload for a deal with no specific criterion match.
 * Used by the preview endpoint when a deal doesn't match any user criteria.
 */
export function buildGeneralPayload(userId: string, deal: Deal): AlertPayload {
  const score = deal.opportunityScore ?? 0

  return {
    dedupeHash:   buildDedupeHash(userId, deal.id, 'general'),
    deal,
    urgency:      computeGeneralUrgency(deal),
    reason:       'SCORE_HIGH',
    reasonDetail: `${deal.origin}→${deal.destination} por ${deal.currency} ${deal.price.toFixed(0)} — score de oportunidade ${score.toFixed(0)}`,
    caveats:      buildCaveats(deal),
    generatedAt:  new Date().toISOString(),
  }
}

// ─── Batch evaluation helper ──────────────────────────────────────────────────

export type EvalResult = {
  payload:    AlertPayload
  isDuplicate: boolean
}

/**
 * Evaluates a single deal against all watchlists and price targets.
 *
 * - Price target matches take priority over watchlist matches.
 * - Returns the first (best) match found, or null if nothing matched.
 */
export function evaluateDeal(
  userId:       string,
  deal:         Deal,
  watchlists:   Watchlist[],
  priceTargets: PriceTarget[],
): AlertPayload | null {
  // Price target matches take priority
  for (const pt of priceTargets) {
    const match = matchPriceTarget(deal, pt)
    if (match) return buildAlertPayload(userId, deal, match)
  }

  // Watchlist matches
  for (const wl of watchlists) {
    const match = matchWatchlist(deal, wl)
    if (match) return buildAlertPayload(userId, deal, match)
  }

  return null
}
