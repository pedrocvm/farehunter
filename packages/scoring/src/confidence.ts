/**
 * Confidence Score (0–100)
 *
 * Measures how trustworthy a fare price is — i.e. how likely the price shown
 * matches the price a user would actually pay if they clicked through now.
 *
 * Factors:
 *   1. Source reliability  — direct airline API > aggregator cache
 *   2. Fare status         — ACTIVE/REVALIDATED > UNVERIFIED > EXPIRED
 *   3. Price age           — penalty for fares fetched hours/days ago
 *   4. Has deeplink        — small bonus for having a direct booking link
 */

import type { FareStatus } from '@farehunter/core'

/** Base confidence by data source. These reflect how close to real-time each source is. */
const SOURCE_BASE: Record<string, number> = {
  ryanair:       90,   // direct airline API, near real-time
  easyjet:       85,
  wizzair:       85,
  vueling:       80,
  transavia:     80,
  tap:           80,
  tap_air:       80,
  iberia:        78,
  lufthansa:     78,
  travelpayouts: 52,   // aggregator cache, up to 48h old
  aviasales:     52,
  mock:          10,
}

const DEFAULT_SOURCE_BASE = 45

/** Adjustments from the FareStatus enum */
const STATUS_DELTA: Record<FareStatus, number> = {
  // Lifecycle (current)
  CANDIDATE:      0,    // fresh discovery, not yet confirmed
  VERIFIED:       +15,  // confirmed at source — highest trust
  STALE:          -20,  // verification window passed
  EXPIRED:        -60,  // confirmed dead
  INCONSISTENT:   -30,  // price drifted ≥10%
  // Legacy / auxiliary
  ACTIVE:         +8,
  REVALIDATED:    +12,
  UNVERIFIED:      0,
  LOW_CONFIDENCE: -18,
  NEEDS_REVIEW:   -10,
  POSSIBLE_ERROR: -35,
}

/** Age penalty — fares get staler over time */
function agePenalty(fetchedAt: Date): number {
  const ageMs = Date.now() - fetchedAt.getTime()
  const ageH  = ageMs / 3_600_000

  if (ageH < 1)   return 0
  if (ageH < 6)   return -4
  if (ageH < 24)  return -10
  if (ageH < 72)  return -20
  return -35
}

export interface ConfidenceInput {
  source:    string
  status:    FareStatus
  fetchedAt: Date
  hasDeeplink: boolean
}

export function computeConfidenceScore(input: ConfidenceInput): number {
  const base   = SOURCE_BASE[input.source.toLowerCase()] ?? DEFAULT_SOURCE_BASE
  const status = STATUS_DELTA[input.status] ?? 0
  const age    = agePenalty(input.fetchedAt)
  const link   = input.hasDeeplink ? +4 : 0

  return Math.max(0, Math.min(100, base + status + age + link))
}

/**
 * Expiry Risk Score (0–100) — higher means the fare is more likely to disappear soon.
 *
 * Used to show urgency in the UI ("offer may expire in X hours").
 */
export function computeExpiryRisk(expiresAt: Date | null): number {
  if (!expiresAt) return 35  // unknown — moderate uncertainty

  const remaining = expiresAt.getTime() - Date.now()
  if (remaining <= 0)          return 100  // already expired
  const hours = remaining / 3_600_000
  if (hours < 2)  return 95
  if (hours < 6)  return 82
  if (hours < 12) return 68
  if (hours < 24) return 55
  if (hours < 72) return 38
  return 20
}
