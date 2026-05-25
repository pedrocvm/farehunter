/**
 * lifecycle.ts
 *
 * State machine for a FareResult. Every status / price transition goes through
 * `transitionFare` so we keep an audit trail (FareStateChange) and re-schedule
 * the next verification atomically.
 *
 *   Discovery cycle:
 *     (no fare)         → CANDIDATE       (executor.ts)
 *
 *   Verification cycle:
 *     CANDIDATE/STALE   → VERIFIED        (price unchanged or <10% drift)
 *     CANDIDATE/STALE   → INCONSISTENT    (price drifted ≥10%)
 *     CANDIDATE/STALE   → EXPIRED         (no longer at source)
 *
 *   Reaper:
 *     VERIFIED          → STALE           (lastVerifiedAt > STALE_AFTER_MS)
 *     STALE             → EXPIRED         (lastVerifiedAt > EXPIRED_AFTER_MS)
 *
 * Verification cadence is *score-driven*. The hotter the opportunity, the
 * faster we re-check it. Cold fares get re-checked rarely so we don't burn
 * rate-limit budget on garbage.
 */

import type { FareStatus, Prisma } from '@farehunter/db'
import { prisma } from '@farehunter/db'
import { logger } from '@farehunter/core'

// ─── Verification schedule (score-based, aggressive) ─────────────────────────
//
// opportunityScore >= 80  →  +30 min   (very promising — recheck fast)
// opportunityScore  60-79 →  +2  h     (decent — slower)
// opportunityScore  < 60  →  +6  h     (cold — almost ignore)
// no score yet (new fare) →  +5  min   (verify ASAP to assign a score)

const MIN_MS    = 60 * 1000
const HOUR_MS   = 60 * MIN_MS

export const STALE_AFTER_MS    = 6  * HOUR_MS   // VERIFIED → STALE after 6 h without recheck
export const EXPIRED_AFTER_MS  = 48 * HOUR_MS   // STALE → EXPIRED after 48 h without recheck
export const FRESH_HOT_MS      = 30 * MIN_MS    // hot fare recheck window
export const FRESH_WARM_MS     = 2  * HOUR_MS   // warm
export const FRESH_COLD_MS     = 6  * HOUR_MS   // cold
export const FRESH_NEW_MS      = 5  * MIN_MS    // brand-new candidate

/** Threshold above which we treat a verification price change as inconsistent. */
export const INCONSISTENT_DRIFT = 0.10   // 10 %

/**
 * Decide when we should next re-check a fare, given its current opportunityScore.
 * @returns Date in the future.
 */
export function computeNextVerificationAt(opportunityScore: number | null | undefined): Date {
  const now = Date.now()
  if (opportunityScore == null)           return new Date(now + FRESH_NEW_MS)
  if (opportunityScore >= 80)             return new Date(now + FRESH_HOT_MS)
  if (opportunityScore >= 60)             return new Date(now + FRESH_WARM_MS)
  return new Date(now + FRESH_COLD_MS)
}

// ─── Transition primitives ───────────────────────────────────────────────────

export interface TransitionInput {
  fareId:      string
  fromStatus:  FareStatus
  toStatus:    FareStatus
  reason:      string
  /** New price observed during this transition (verifier sets it; reaper omits). */
  newPrice?:   number
  /** Old price recorded in the FareResult (used for the audit trail) */
  oldPrice?:   number
  /** opportunityScore as it stands now (used to compute the next check time) */
  opportunityScore?: number | null
  /** Force a specific nextVerificationAt (overrides score-based default) */
  nextVerificationAt?: Date | null
  /** Mark verifiedAt/lastVerifiedAt = now (true for any successful confirmation) */
  bumpVerifiedAt?: boolean
  /** Raw payload from the verifier — kept for debugging */
  rawPayload?: Prisma.InputJsonValue
}

export interface TransitionResult {
  ok:           boolean
  fareId:       string
  fromStatus:   FareStatus
  toStatus:     FareStatus
  nextVerifyAt: Date | null
}

/**
 * Atomically transition a FareResult to a new status. Records the event in
 * `fare_state_changes` and updates lifecycle bookkeeping fields.
 *
 * Returns `{ ok: false }` if the fare disappeared mid-update.
 */
export async function transitionFare(input: TransitionInput): Promise<TransitionResult> {
  const {
    fareId,
    fromStatus,
    toStatus,
    reason,
    newPrice,
    oldPrice,
    opportunityScore,
    bumpVerifiedAt = false,
    rawPayload,
  } = input

  const nowDate = new Date()

  // Resolve nextVerificationAt:
  //   - explicit override wins
  //   - EXPIRED fares are never re-checked again
  //   - everything else gets a score-based schedule
  const nextVerifyAt: Date | null =
    input.nextVerificationAt !== undefined
      ? input.nextVerificationAt
      : toStatus === 'EXPIRED'
        ? null
        : computeNextVerificationAt(opportunityScore)

  const priceDrifted = newPrice != null && oldPrice != null && newPrice !== oldPrice

  try {
    await prisma.$transaction(async (tx) => {
      // 1. Audit trail
      await tx.fareStateChange.create({
        data: {
          fareResultId: fareId,
          fromStatus,
          toStatus,
          ...(oldPrice != null && { fromPrice: oldPrice }),
          ...(newPrice != null && { toPrice:   newPrice }),
          reason,
        },
      })

      // 2. Update the FareResult itself
      const updateData: Prisma.FareResultUpdateInput = {
        status:               toStatus,
        classificationReason: reason,
        nextVerificationAt:   nextVerifyAt,
        updatedAt:            nowDate,
      }
      if (bumpVerifiedAt) {
        updateData.lastVerifiedAt = nowDate
        updateData.verifiedAt     = nowDate
        updateData.verificationCount = { increment: 1 }
      }
      if (newPrice != null) {
        updateData.lastVerificationPrice = newPrice
        // Only mutate the canonical price field if we accept this drift.
        // INCONSISTENT keeps the original price so downstream consumers can
        // compare the two; VERIFIED accepts the new price as truth.
        if (toStatus === 'VERIFIED') updateData.price = newPrice
        if (priceDrifted) updateData.priceChangedCount = { increment: 1 }
      }
      if (rawPayload !== undefined) {
        updateData.rawPayload = rawPayload
      }

      await tx.fareResult.update({ where: { id: fareId }, data: updateData })
    })

    return { ok: true, fareId, fromStatus, toStatus, nextVerifyAt }
  } catch (err) {
    logger.warn({ err, fareId, fromStatus, toStatus }, 'lifecycle: transition failed')
    return { ok: false, fareId, fromStatus, toStatus, nextVerifyAt: null }
  }
}

// ─── Helpers used by the verifier ────────────────────────────────────────────

/** Did the new price drift more than INCONSISTENT_DRIFT relative to the old? */
export function isPriceInconsistent(oldPrice: number, newPrice: number): boolean {
  if (oldPrice <= 0) return false
  return Math.abs(newPrice - oldPrice) / oldPrice >= INCONSISTENT_DRIFT
}
