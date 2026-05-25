/**
 * Opportunity Score (0–100)
 *
 * Measures how good a fare is relative to historical prices for the same route
 * and departure month.
 *
 * Scale:
 *   90–100  Exceptional — 30%+ below typical price
 *   75–89   Very good   — 20–30% below typical
 *   60–74   Good        — 10–20% below typical
 *   50–59   Average     — at or slightly above typical
 *   < 50    Poor        — significantly above typical (unlikely to alert)
 *
 * When no history exists the score is 50 (neutral) — we neither promote nor
 * penalise fares we have no reference for.
 */

/** Minimum number of historical samples before we trust the average. */
const MIN_HISTORY_SAMPLES = 3

export interface OpportunityInput {
  price: number
  currency: string     // price currency
  /** Rolling average price for the same route+month, in the same currency. null = no history */
  historicalAvg: number | null
  /** Number of samples that produced historicalAvg. 0 or undefined = no history */
  historicalCount?: number
}

export function computeOpportunityScore(input: OpportunityInput): number {
  const { price, historicalAvg, historicalCount } = input

  // No reliable history — neutral score
  if (
    historicalAvg == null ||
    historicalAvg <= 0 ||
    (historicalCount != null && historicalCount < MIN_HISTORY_SAMPLES)
  ) {
    return 50
  }

  // Fraction below average: positive = cheaper than average
  const relDiscount = (historicalAvg - price) / historicalAvg

  if (relDiscount >= 0.50) return 100
  if (relDiscount >= 0.40) return 95
  if (relDiscount >= 0.30) return 90
  if (relDiscount >= 0.25) return 85
  if (relDiscount >= 0.20) return 78
  if (relDiscount >= 0.15) return 72
  if (relDiscount >= 0.10) return 65
  if (relDiscount >= 0.05) return 58
  if (relDiscount >= 0.00) return 52  // at average
  if (relDiscount >= -0.10) return 46
  if (relDiscount >= -0.20) return 38
  return Math.max(0, Math.round(38 + relDiscount * 100))
}

/**
 * Derive an AlertLevel from the combined opportunity + confidence scores.
 *
 * Used by the scanner to decide whether to trigger a notification.
 */
export function deriveAlertLevel(
  opportunityScore: number,
  confidenceScore:  number,
): 'NORMAL' | 'STRONG' | 'EXCELLENT' | 'RARE' {
  if (opportunityScore >= 90 && confidenceScore >= 70) return 'EXCELLENT'
  if (opportunityScore >= 82 && confidenceScore >= 65) return 'RARE'
  if (opportunityScore >= 70 && confidenceScore >= 55) return 'STRONG'
  return 'NORMAL'
}
