/**
 * FareHunter Scanner — entry point
 *
 * Autonomous fare radar. Scans watchlists, price targets and priority routes
 * across all registered adapters on a recurring schedule.
 *
 * Environment variables
 * ─────────────────────
 * SCANNER_RUN_ONCE       true | false          (default: false)
 * SCANNER_CYCLE_MS       milliseconds          (default: 14400000 = 4h)
 * SCANNER_CONCURRENCY    integer               (default: 3)
 * SCANNER_MONTHS_AHEAD   integer               (default: 3)
 * SCANNER_MAX_PAIRS      integer               (default: 60 per route)
 * SCANNER_INTERVAL_MS    milliseconds          (default: 14400000 = 4h, cooldown)
 *
 * Adapters enabled (add/remove as needed):
 *   RYANAIR_ENABLED        true | false (default: true)
 *   RYANAIR_CALENDAR_MONTHS integer     (default: 1)
 *
 * Alerts:
 *   TELEGRAM_BOT_TOKEN   required for Telegram notifications
 */

import { config } from 'dotenv'
import { resolve } from 'path'
import { fileURLToPath } from 'url'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
config({ path: resolve(__dirname, '../../../.env') })

import { logger } from '@farehunter/core'
import { AdapterRegistry, RyanairFareAdapter, WizzairFareAdapter, TapFareAdapter, KiwiFareAdapter } from '@farehunter/adapters'
import { FareScanner } from './scanner.js'

function buildRegistry(): AdapterRegistry {
  const registry = new AdapterRegistry()

  // Ryanair — direct airline API scraping, high confidence
  // Covers: all European short/medium-haul routes
  if (process.env['RYANAIR_ENABLED'] !== 'false') {
    registry.register(new RyanairFareAdapter({
      calendarMonths: parseInt(process.env['RYANAIR_CALENDAR_MONTHS'] ?? '1', 10),
      requestDelayMs: 400,
    }))
    logger.info('scanner: registered adapter: ryanair')
  }

  // Wizz Air — direct API scraping via /Api/asset/farechart
  // Covers: Central/Eastern Europe, UK, Iberia, Italy, MENA
  if (process.env['WIZZAIR_ENABLED'] !== 'false') {
    registry.register(new WizzairFareAdapter({}))
    logger.info('scanner: registered adapter: wizzair')
  }

  // Kiwi.com Tequila — live multi-source search for routes no scraper covers
  // (PT↔Brazil, long-haul, multi-leg). Requires KIWI_API_KEY env var.
  // This is *not* an aggregator cache — Tequila does real-time queries.
  if (process.env['KIWI_ENABLED'] !== 'false') {
    const kiwi = KiwiFareAdapter.fromEnv()
    if (kiwi) {
      registry.register(kiwi)
      logger.info('scanner: registered adapter: kiwi')
    } else {
      logger.info('scanner: kiwi skipped (no KIWI_API_KEY)')
    }
  }

  // TAP Air Portugal — direct fetch on /api/calendar (public, no auth)
  // Covers: LIS/OPO ↔ Brazil, Africa, North America
  if (process.env['TAP_ENABLED'] !== 'false') {
    registry.register(new TapFareAdapter({ timeoutMs: 12_000 }))
    logger.info('scanner: registered adapter: tap')
  }

  if (registry.count() === 0) {
    logger.warn('scanner: no adapters registered — check RYANAIR_ENABLED / TAP_ENABLED')
  }

  return registry
}

async function main(): Promise<void> {
  logger.info('scanner: starting up')

  const registry  = buildRegistry()
  const runOnce   = process.env['SCANNER_RUN_ONCE'] === 'true'
  const scanner   = new FareScanner(registry)

  if (runOnce) {
    logger.info('scanner: one-shot mode')
    await scanner.runOnce()
    logger.info({ stats: scanner.stats }, 'scanner: one-shot complete')
    process.exit(0)
  }

  const { stop } = scanner.start()

  async function shutdown(signal: string): Promise<void> {
    logger.info({ signal }, 'scanner: shutdown signal received')
    await stop()
    logger.info({ stats: scanner.stats }, 'scanner: final stats')
    process.exit(0)
  }

  process.on('SIGTERM', () => { void shutdown('SIGTERM') })
  process.on('SIGINT',  () => { void shutdown('SIGINT') })
}

main().catch((err) => {
  logger.fatal({ err }, 'scanner: fatal startup error')
  process.exit(1)
})
