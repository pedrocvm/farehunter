/**
 * reaper.ts
 *
 * Time-based garbage collector for the lifecycle. Runs at the end of every
 * scanner cycle (and can be triggered standalone).
 *
 *   VERIFIED  with lastVerifiedAt > STALE_AFTER_MS    → STALE
 *   CANDIDATE with createdAt      > STALE_AFTER_MS    → STALE
 *                (never confirmed at source — treat as suspicious)
 *   STALE     with lastVerifiedAt > EXPIRED_AFTER_MS  → EXPIRED
 *                (gave up — verifier was unable to confirm)
 *
 * The reaper is the only part of the system that flips fares to STALE
 * without an adapter call. EXPIRED transitions can come from either the
 * verifier (confirmed dead at source) or the reaper (timed out trying).
 */

import { prisma } from '@farehunter/db'
import { logger } from '@farehunter/core'
import { STALE_AFTER_MS, EXPIRED_AFTER_MS, transitionFare } from './lifecycle.js'

export interface ReaperStats {
  toStale:    number
  toExpired:  number
  errors:     number
  durationMs: number
}

export async function runReaper(): Promise<ReaperStats> {
  const start = Date.now()
  const stats: ReaperStats = { toStale: 0, toExpired: 0, errors: 0, durationMs: 0 }

  const staleCutoff   = new Date(Date.now() - STALE_AFTER_MS)
  const expiredCutoff = new Date(Date.now() - EXPIRED_AFTER_MS)

  // 1. VERIFIED → STALE (no successful recheck within STALE_AFTER_MS)
  const verifiedDue = await prisma.fareResult.findMany({
    where: {
      status:         'VERIFIED',
      lastVerifiedAt: { lt: staleCutoff },
    },
    select: { id: true, status: true, opportunityScore: true, price: true },
    take: 500,
  }).catch(() => [])

  for (const f of verifiedDue) {
    const res = await transitionFare({
      fareId:           f.id,
      fromStatus:       f.status,
      toStatus:         'STALE',
      reason:           `no verification within ${(STALE_AFTER_MS / 3_600_000).toFixed(0)}h`,
      oldPrice:         Number(f.price),
      opportunityScore: f.opportunityScore,
      // Force an immediate recheck slot — STALE fares must be revalidated ASAP.
      nextVerificationAt: new Date(),
    })
    if (res.ok) stats.toStale++; else stats.errors++
  }

  // 2. CANDIDATE → STALE (never verified, and we've been sitting on it too long)
  const candidatesDue = await prisma.fareResult.findMany({
    where: {
      status:        'CANDIDATE',
      lastVerifiedAt: null,
      createdAt:     { lt: staleCutoff },
    },
    select: { id: true, status: true, opportunityScore: true, price: true },
    take: 500,
  }).catch(() => [])

  for (const f of candidatesDue) {
    const res = await transitionFare({
      fareId:           f.id,
      fromStatus:       f.status,
      toStatus:         'STALE',
      reason:           `candidate never verified within ${(STALE_AFTER_MS / 3_600_000).toFixed(0)}h`,
      oldPrice:         Number(f.price),
      opportunityScore: f.opportunityScore,
      nextVerificationAt: new Date(),
    })
    if (res.ok) stats.toStale++; else stats.errors++
  }

  // 3. STALE → EXPIRED (verifier failed to confirm for too long; assume dead)
  const expiredDue = await prisma.fareResult.findMany({
    where: {
      status: 'STALE',
      OR: [
        { lastVerifiedAt: { lt: expiredCutoff } },
        { lastVerifiedAt: null, createdAt: { lt: expiredCutoff } },
      ],
    },
    select: { id: true, status: true, opportunityScore: true, price: true },
    take: 500,
  }).catch(() => [])

  for (const f of expiredDue) {
    const res = await transitionFare({
      fareId:           f.id,
      fromStatus:       f.status,
      toStatus:         'EXPIRED',
      reason:           `stale longer than ${(EXPIRED_AFTER_MS / 3_600_000).toFixed(0)}h — assumed dead`,
      oldPrice:         Number(f.price),
      opportunityScore: f.opportunityScore,
    })
    if (res.ok) stats.toExpired++; else stats.errors++
  }

  stats.durationMs = Date.now() - start
  if (stats.toStale + stats.toExpired + stats.errors > 0) {
    logger.info(stats, 'reaper: pass complete')
  }
  return stats
}
