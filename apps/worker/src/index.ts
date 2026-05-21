/**
 * FareHunter Worker — entry point
 *
 * Selects the adapter, then either:
 *   - runs once and exits   (WORKER_RUN_ONCE=true)
 *   - starts the poll loop  (default, every WORKER_INTERVAL_MS ms)
 *
 * Environment variables
 * ─────────────────────
 * FARE_PROVIDER          travelpayouts | mock (default: mock)
 * WORKER_RUN_ONCE        true | false         (default: false)
 * WORKER_INTERVAL_MS     milliseconds         (default: 300000 = 5 min)
 * WORKER_BATCH_SIZE      integer              (default: 10)
 *
 * Provider-specific (when FARE_PROVIDER=travelpayouts):
 * TRAVELPAYOUTS_TOKEN    required
 * TRAVELPAYOUTS_MARKER   required
 * TRAVELPAYOUTS_BASE_URL optional
 * TRAVELPAYOUTS_CURRENCY optional (default: usd)
 */

import { config } from 'dotenv'
import { resolve } from 'path'
import { fileURLToPath } from 'url'

// Load .env from monorepo root — credentials never committed, read at runtime only
const __dirname = fileURLToPath(new URL('.', import.meta.url))
config({ path: resolve(__dirname, '../../../.env') })

import { logger } from '@farehunter/core'
import { buildRegistry } from './adapter-factory.js'
import { runOnce, startLoop } from './scheduler.js'

async function main(): Promise<void> {
  const registry = buildRegistry()
  const runOnceMode = process.env['WORKER_RUN_ONCE'] === 'true'

  if (runOnceMode) {
    await runOnce(registry)
    process.exit(0)
  }

  const { stop } = startLoop(registry)

  // ─── Graceful shutdown ──────────────────────────────────────────────────
  async function shutdown(signal: string): Promise<void> {
    logger.info({ signal }, 'worker: shutdown signal received')
    await stop()
    logger.info('worker: shutdown complete')
    process.exit(0)
  }

  process.on('SIGTERM', () => { void shutdown('SIGTERM') })
  process.on('SIGINT',  () => { void shutdown('SIGINT') })
}

main().catch((err) => {
  logger.fatal({ err }, 'worker: fatal startup error')
  process.exit(1)
})
