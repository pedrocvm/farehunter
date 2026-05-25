/**
 * scanner.ts
 *
 * Main scan cycle orchestrator.
 *
 * Each cycle:
 *   1. Planner   → decides which routes/dates to scan
 *   2. Executor  → runs each scan target across all adapters
 *   3. Alerter   → checks if any results trigger PriceTarget notifications
 *
 * The cycle runs on a configurable interval (SCANNER_CYCLE_MS, default 4h).
 * After each cycle, scanned routes are "cooling down" and won't be re-scanned
 * until the interval expires (handled in the planner via fetchedAt).
 *
 * Concurrency: scan targets are processed in small parallel batches
 * (SCANNER_CONCURRENCY) to avoid overloading sources while still being fast.
 */

import { logger } from '@farehunter/core'
import type { AdapterRegistry } from '@farehunter/adapters'
import { planNextCycle } from './planner.js'
import { executeScan } from './executor.js'
import { checkAndAlert } from './alerter.js'
import { runVerification } from './verifier.js'
import { runReaper } from './reaper.js'

const DEFAULT_CYCLE_MS  = 4 * 60 * 60 * 1000   // 4 hours
const DEFAULT_CONCURRENCY = 3                    // parallel scan targets

export interface ScannerStats {
  cyclesCompleted:   number
  totalFaresFound:   number
  totalUpserted:     number
  alertsTriggered:   number
  totalVerified:     number
  totalInconsistent: number
  totalExpired:      number
  totalStale:        number
  lastCycleMs:       number
  lastCycleAt:       Date | null
}

export class FareScanner {
  private readonly registry:    AdapterRegistry
  private readonly cycleMs:     number
  private readonly concurrency: number

  private stopped = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private inProgressCycle: Promise<void> | null = null

  readonly stats: ScannerStats = {
    cyclesCompleted:   0,
    totalFaresFound:   0,
    totalUpserted:     0,
    alertsTriggered:   0,
    totalVerified:     0,
    totalInconsistent: 0,
    totalExpired:      0,
    totalStale:        0,
    lastCycleMs:       0,
    lastCycleAt:       null,
  }

  constructor(registry: AdapterRegistry, options: { cycleMs?: number; concurrency?: number } = {}) {
    this.registry    = registry
    this.cycleMs     = options.cycleMs     ?? parseInt(process.env['SCANNER_CYCLE_MS'] ?? String(DEFAULT_CYCLE_MS), 10)
    this.concurrency = options.concurrency ?? parseInt(process.env['SCANNER_CONCURRENCY'] ?? String(DEFAULT_CONCURRENCY), 10)
  }

  /**
   * Run a single scan cycle immediately and return.
   * Useful for one-shot mode (SCANNER_RUN_ONCE=true).
   */
  async runOnce(): Promise<void> {
    await this.cycle()
  }

  /**
   * Start the recurring scan loop.
   * Returns a stop() function for graceful shutdown.
   */
  start(): { stop: () => Promise<void> } {
    logger.info(
      { cycleMs: this.cycleMs, concurrency: this.concurrency, adapters: this.registry.count() },
      'scanner: loop started',
    )

    this.inProgressCycle = this.cycle()
      .catch((err) => logger.error({ err }, 'scanner: unhandled error in initial cycle'))
      .finally(() => {
        this.inProgressCycle = null
        this.scheduleNext()
      })

    return {
      stop: async () => {
        this.stopped = true
        if (this.timer) clearTimeout(this.timer)
        if (this.inProgressCycle) await this.inProgressCycle
        logger.info('scanner: stopped gracefully')
      },
    }
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  private scheduleNext(): void {
    if (this.stopped) return
    this.timer = setTimeout(() => {
      this.inProgressCycle = this.cycle()
        .catch((err) => logger.error({ err }, 'scanner: unhandled error in cycle'))
        .finally(() => {
          this.inProgressCycle = null
          this.scheduleNext()
        })
    }, this.cycleMs)
  }

  private async cycle(): Promise<void> {
    const cycleStart = Date.now()
    logger.info('scanner: cycle start')

    // ── 1. Verify ─────────────────────────────────────────────────────────────
    // Recheck due fares first so any drift/expiry doesn't pollute discovery
    // results downstream.
    const verifyStats = await runVerification(this.registry).catch((err) => {
      logger.warn({ err }, 'scanner: verifier failed')
      return null
    })

    // ── 2. Reap ───────────────────────────────────────────────────────────────
    // Flip VERIFIED → STALE and STALE → EXPIRED based on age.
    const reaperStats = await runReaper().catch((err) => {
      logger.warn({ err }, 'scanner: reaper failed')
      return null
    })

    // ── 3. Plan ───────────────────────────────────────────────────────────────
    const targets = await planNextCycle()

    let faresFound = 0
    let upserted   = 0

    if (targets.length === 0) {
      logger.info('scanner: no scan targets this cycle (verifier+reaper still ran)')
    } else {
      logger.info({ targets: targets.length }, 'scanner: starting discovery')

      // ── 4. Discover in parallel batches ─────────────────────────────────────
      for (let i = 0; i < targets.length; i += this.concurrency) {
        if (this.stopped) break

        const batch = targets.slice(i, i + this.concurrency)
        const results = await Promise.allSettled(
          batch.map((target) => executeScan(target, this.registry)),
        )

        for (const result of results) {
          if (result.status === 'fulfilled') {
            faresFound += result.value.faresFound
            upserted   += result.value.upserted
          } else {
            logger.warn({ err: result.reason }, 'scanner: scan target failed')
          }
        }
      }
    }

    // ── 5. Alert ──────────────────────────────────────────────────────────────
    const alertResult = await checkAndAlert().catch((err) => {
      logger.warn({ err }, 'scanner: alerter failed')
      return { triggered: 0, skipped: 0 }
    })

    // ── 6. Update stats ───────────────────────────────────────────────────────
    const cycleMs = Date.now() - cycleStart
    this.stats.cyclesCompleted++
    this.stats.totalFaresFound  += faresFound
    this.stats.totalUpserted    += upserted
    this.stats.alertsTriggered  += alertResult.triggered
    if (verifyStats) {
      this.stats.totalVerified     += verifyStats.verified
      this.stats.totalInconsistent += verifyStats.inconsistent
      this.stats.totalExpired      += verifyStats.expired
    }
    if (reaperStats) {
      this.stats.totalStale   += reaperStats.toStale
      this.stats.totalExpired += reaperStats.toExpired
    }
    this.stats.lastCycleMs = cycleMs
    this.stats.lastCycleAt = new Date()

    logger.info(
      {
        targets:         targets.length,
        faresFound,
        upserted,
        verifier:        verifyStats,
        reaper:          reaperStats,
        alertsTriggered: alertResult.triggered,
        cycleMs,
      },
      'scanner: cycle complete',
    )
  }
}
