/**
 * @farehunter/scoring
 *
 * Computes quality scores for fare results. All functions are pure — they take
 * only the fare data they need and return numbers. No DB calls here.
 *
 * Typical usage (in the scanner / fare-persister):
 *
 *   const scores = scoreFare(fare, { historicalAvg: 320, historicalCount: 12 })
 *   // → { opportunityScore: 78, confidenceScore: 85, alertLevel: 'STRONG', ... }
 */

import { z } from 'zod'
import type { NormalizedFareResult } from '@farehunter/core'
import { computeOpportunityScore, deriveAlertLevel } from './opportunity.js'
import { computeConfidenceScore, computeExpiryRisk } from './confidence.js'

export { computeOpportunityScore, deriveAlertLevel } from './opportunity.js'
export { computeConfidenceScore, computeExpiryRisk } from './confidence.js'

// ─── Score result schema (kept for runtime validation) ────────────────────────

export const ScoreResultSchema = z.object({
  opportunityScore: z.number().min(0).max(100),
  confidenceScore:  z.number().min(0).max(100),
  personalFitScore: z.number().min(0).max(100),
  expiryRiskScore:  z.number().min(0).max(100),
  travelFriction:   z.number().min(0).max(100),
})

export type ScoreResult = z.infer<typeof ScoreResultSchema> & {
  alertLevel: 'NORMAL' | 'STRONG' | 'EXCELLENT' | 'RARE'
}

// ─── Scoring context ──────────────────────────────────────────────────────────

export interface ScoringContext {
  /**
   * Historical average price for the same route + departure month, in the
   * same currency as the fare. Obtained from the PriceHistory table.
   * Omit or pass null when no history is available.
   */
  historicalAvg?:   number | null
  historicalCount?: number
}

// ─── Main entry point ─────────────────────────────────────────────────────────

/**
 * Compute all scores for a fare result.
 *
 * @param fare    - the NormalizedFareResult to score
 * @param context - optional pricing context (historical avg from DB, etc.)
 */
export function scoreFare(
  fare:    NormalizedFareResult,
  context: ScoringContext = {},
): ScoreResult {
  const opportunityScore = computeOpportunityScore({
    price:         fare.price,
    currency:      fare.currency,
    historicalAvg: context.historicalAvg ?? null,
    ...(context.historicalCount != null && { historicalCount: context.historicalCount }),
  })

  const confidenceScore = computeConfidenceScore({
    source:      fare.source,
    status:      fare.status,
    fetchedAt:   new Date(fare.fetchedAt),
    hasDeeplink: !!fare.deeplink,
  })

  const expiryRiskScore = computeExpiryRisk(
    fare.expiresAt ? new Date(fare.expiresAt) : null,
  )

  const alertLevel = deriveAlertLevel(opportunityScore, confidenceScore)

  return {
    opportunityScore,
    confidenceScore,
    personalFitScore: 50,  // personalised scoring requires user prefs — future work
    expiryRiskScore,
    travelFriction:   20,  // friction scoring requires user prefs — future work
    alertLevel,
  }
}
