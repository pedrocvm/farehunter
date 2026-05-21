/**
 * scheduler.ts
 *
 * Two modes of operation, selected via environment variable:
 *
 *   WORKER_RUN_ONCE=true   → one-shot: process all pending jobs once and exit.
 *                            Useful for local development and CI smoke tests.
 *
 *   (default)              → loop: process jobs every WORKER_INTERVAL_MS
 *                            milliseconds (default: 5 minutes).
 *
 * Both modes share the same `tick()` function that processes the current batch
 * of PENDING jobs.
 */

import { logger } from '@farehunter/core'
import type { AdapterRegistry } from '@farehunter/adapters'
import { pickPendingJobIds, runJob } from './job-runner.js'

const DEFAULT_INTERVAL_MS = 5 * 60 * 1000   // 5 minutes
const DEFAULT_BATCH_SIZE  = 10

/**
 * Process one batch of pending jobs.
 * Runs jobs sequentially within the batch to keep DB load predictable.
 */
async function tick(registry: AdapterRegistry): Promise<void> {
  const batchSize = Number(process.env['WORKER_BATCH_SIZE'] ?? DEFAULT_BATCH_SIZE)
  const ids = await pickPendingJobIds(batchSize)

  if (ids.length === 0) {
    logger.debug('scheduler: no pending jobs — idle')
    return
  }

  logger.info({ count: ids.length }, 'scheduler: processing batch')

  for (const id of ids) {
    const result = await runJob(id, registry)
    logger.info({ jobId: id, ...result }, 'scheduler: job result')
  }
}

/**
 * Run once and exit.
 */
export async function runOnce(registry: AdapterRegistry): Promise<void> {
  logger.info('scheduler: one-shot mode — processing all pending jobs')
  await tick(registry)
  logger.info('scheduler: one-shot complete')
}

/**
 * Start the recurring loop.
 * Returns a `stop()` function that cancels the next scheduled tick and
 * resolves once any in-progress tick finishes (graceful shutdown).
 */
export function startLoop(registry: AdapterRegistry): { stop: () => Promise<void> } {
  const intervalMs = Number(process.env['WORKER_INTERVAL_MS'] ?? DEFAULT_INTERVAL_MS)
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let inProgressTick: Promise<void> | null = null

  logger.info({ intervalMs }, 'scheduler: loop started')

  function schedule(): void {
    if (stopped) return
    timer = setTimeout(async () => {
      inProgressTick = tick(registry).catch((err) => {
        logger.error({ err }, 'scheduler: unhandled error in tick')
      })
      await inProgressTick
      inProgressTick = null
      schedule()
    }, intervalMs)
  }

  // Kick off first tick immediately, then schedule recurring runs
  inProgressTick = tick(registry)
    .catch((err) => {
      logger.error({ err }, 'scheduler: unhandled error in initial tick')
    })
    .finally(() => {
      inProgressTick = null
      schedule()
    })

  return {
    stop: async () => {
      stopped = true
      if (timer !== null) clearTimeout(timer)
      if (inProgressTick) await inProgressTick
      logger.info('scheduler: loop stopped gracefully')
    },
  }
}
