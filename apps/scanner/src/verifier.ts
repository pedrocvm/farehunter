/**
 * verifier.ts
 *
 * Re-checks fares at source. This is the "is the porra still real?" loop.
 *
 * Each verifier pass:
 *   1. Pull every fare whose nextVerificationAt has elapsed (priority queue by
 *      opportunityScore desc — hot fares first).
 *   2. For each fare, ask the same adapter(s) for the same (origin, dest, date)
 *      and look for the *exact* same resultHash. If the adapter does not return
 *      that fare → it's gone (EXPIRED). If the price drifted ≥10 % → INCONSISTENT.
 *      Otherwise → VERIFIED.
 *   3. Every transition goes through `lifecycle.transitionFare` so we get the
 *      audit trail and the new nextVerificationAt is computed from the score.
 *
 * Concurrency is bounded by SCANNER_VERIFY_CONCURRENCY (default 4). We don't
 * want a Ryanair stampede when 200 fares are due at the same time.
 */

import { prisma } from '@farehunter/db'
import { logger } from '@farehunter/core'
import type { AdapterRegistry, NormalizedFareResult } from '@farehunter/adapters'
import { transitionFare, isPriceInconsistent } from './lifecycle.js'

const DEFAULT_BATCH_SIZE    = 80
const DEFAULT_CONCURRENCY   = 4
const VERIFIABLE_STATUSES   = ['CANDIDATE', 'VERIFIED', 'STALE'] as const

export interface VerifierStats {
  picked:        number  // fares pulled from the queue
  verified:      number  // confirmed at source, price within drift
  inconsistent:  number  // confirmed at source, price drifted ≥10%
  expired:       number  // adapter no longer returns this fare
  skipped:       number  // adapter unavailable for this route or fare
  errors:        number
  durationMs:    number
}

export interface VerifierOptions {
  batchSize?:   number
  concurrency?: number
}

/**
 * Run one verification pass. Picks up to `batchSize` due fares, re-checks them
 * against the registered adapters, and transitions each one accordingly.
 */
export async function runVerification(
  registry: AdapterRegistry,
  options:  VerifierOptions = {},
): Promise<VerifierStats> {
  const start       = Date.now()
  const batchSize   = options.batchSize   ?? parseInt(process.env['SCANNER_VERIFY_BATCH']      ?? String(DEFAULT_BATCH_SIZE),  10)
  const concurrency = options.concurrency ?? parseInt(process.env['SCANNER_VERIFY_CONCURRENCY']?? String(DEFAULT_CONCURRENCY), 10)

  const stats: VerifierStats = {
    picked: 0, verified: 0, inconsistent: 0, expired: 0, skipped: 0, errors: 0, durationMs: 0,
  }

  // 1. Pick the work — fares whose recheck window has elapsed.
  //    Hot fares (high opportunityScore) first; ties broken by oldest schedule.
  const due = await prisma.fareResult.findMany({
    where: {
      status:             { in: [...VERIFIABLE_STATUSES] },
      nextVerificationAt: { lte: new Date() },
    },
    orderBy: [
      { opportunityScore:   'desc' },
      { nextVerificationAt: 'asc'  },
    ],
    take: batchSize,
    include: { route: true },
  }).catch((err) => {
    logger.error({ err }, 'verifier: queue query failed')
    return []
  })

  stats.picked = due.length
  if (due.length === 0) {
    stats.durationMs = Date.now() - start
    return stats
  }

  logger.info({ picked: due.length, concurrency }, 'verifier: starting pass')

  // 2. Process in bounded concurrency batches
  for (let i = 0; i < due.length; i += concurrency) {
    const slice = due.slice(i, i + concurrency)
    const results = await Promise.allSettled(
      slice.map((fare) => verifyOne(fare, registry)),
    )

    for (const r of results) {
      if (r.status === 'fulfilled') {
        switch (r.value) {
          case 'verified':     stats.verified++;     break
          case 'inconsistent': stats.inconsistent++; break
          case 'expired':      stats.expired++;      break
          case 'skipped':      stats.skipped++;      break
        }
      } else {
        stats.errors++
        logger.warn({ err: r.reason }, 'verifier: fare check threw')
      }
    }
  }

  stats.durationMs = Date.now() - start
  logger.info(stats, 'verifier: pass complete')
  return stats
}

// ─── Single-fare check ───────────────────────────────────────────────────────

type FareWithRoute = Awaited<ReturnType<typeof prisma.fareResult.findMany>>[number] & {
  route: { originCode: string; destinationCode: string }
}

type Outcome = 'verified' | 'inconsistent' | 'expired' | 'skipped'

async function verifyOne(
  fare:     FareWithRoute,
  registry: AdapterRegistry,
): Promise<Outcome> {
  const departureYMD = fare.departureAt.toISOString().slice(0, 10)
  const oldPrice     = Number(fare.price)

  // Only ask adapters that produced this fare originally. Falling back to
  // "all adapters" would create cross-contamination (e.g. asking Ryanair to
  // verify a TAP fare).
  const adapter = registry.getAll().find((a) => a.name === fare.source)
  if (!adapter) {
    logger.debug({ fareId: fare.id, source: fare.source }, 'verifier: source adapter not registered, skipping')
    return 'skipped'
  }

  let fares: NormalizedFareResult[]
  try {
    fares = await adapter.search({
      origin:        fare.route.originCode,
      destination:   fare.route.destinationCode,
      departureDate: departureYMD,
      ...(fare.returnAt && { returnDate: fare.returnAt.toISOString().slice(0, 10) }),
      cabinClass:    'ECONOMY',
      passengers:    { adults: 1, children: 0, infants: 0 },
    })
  } catch (err) {
    logger.warn({ err, fareId: fare.id, source: fare.source }, 'verifier: adapter search threw — leaving for retry')
    return 'skipped'
  }

  // 3a. Look for the exact same resultHash → price unchanged → VERIFIED.
  const exactMatch = fares.find((f) => f.resultHash === fare.resultHash)
  if (exactMatch) {
    await transitionFare({
      fareId:           fare.id,
      fromStatus:       fare.status,
      toStatus:         'VERIFIED',
      reason:           `verified at source — hash match (€${oldPrice.toFixed(2)})`,
      bumpVerifiedAt:   true,
      opportunityScore: fare.opportunityScore,
      rawPayload:       exactMatch as unknown as object,
    })
    return 'verified'
  }

  // 3b. Same route + same departure exists but at a different price?
  //     → INCONSISTENT (big drift) or VERIFIED (small drift, accept new price).
  const sameSlot = fares.find((f) =>
    f.routeOrigin      === fare.route.originCode &&
    f.routeDestination === fare.route.destinationCode &&
    f.departureAt.slice(0, 10) === departureYMD &&
    f.airlineCode      === fare.airlineCode,
  )

  if (sameSlot) {
    const newPrice = sameSlot.price
    const drifted  = isPriceInconsistent(oldPrice, newPrice)
    const toStatus = drifted ? 'INCONSISTENT' : 'VERIFIED'
    const reason   = drifted
      ? `price drifted ${pct(oldPrice, newPrice)} (€${oldPrice.toFixed(2)} → €${newPrice.toFixed(2)})`
      : `verified at source — price drift ${pct(oldPrice, newPrice)} within tolerance`

    await transitionFare({
      fareId:           fare.id,
      fromStatus:       fare.status,
      toStatus,
      reason,
      oldPrice,
      newPrice,
      bumpVerifiedAt:   !drifted,    // INCONSISTENT keeps the old verifiedAt
      opportunityScore: fare.opportunityScore,
      rawPayload:       sameSlot as unknown as object,
    })
    return drifted ? 'inconsistent' : 'verified'
  }

  // 3c. Adapter returned no fare for this slot → EXPIRED.
  await transitionFare({
    fareId:     fare.id,
    fromStatus: fare.status,
    toStatus:   'EXPIRED',
    reason:     'no longer offered by source on recheck',
    oldPrice,
    opportunityScore: fare.opportunityScore,
  })
  return 'expired'
}

// ─── tiny utils ──────────────────────────────────────────────────────────────

function pct(from: number, to: number): string {
  if (from <= 0) return 'n/a'
  const diff = ((to - from) / from) * 100
  const sign = diff >= 0 ? '+' : ''
  return `${sign}${diff.toFixed(1)}%`
}
