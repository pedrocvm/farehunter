/**
 * planner.ts
 *
 * Decides WHAT to scan in the next cycle.
 *
 * Sources of scan targets (in priority order):
 *   1. Active PriceTargets  — user-defined routes with a max-price goal
 *   2. Active Watchlists    — user-defined routes without a specific price goal
 *   3. High-priority routes — routes flagged as priority=2+ in the Route table
 *
 * Each target is checked for "freshness": if the route was recently scanned
 * (within SCAN_INTERVAL_MS), it is skipped to avoid hammering sources.
 *
 * The planner also expands each route into a set of ScanTargets — the exact
 * (origin, destination, date) triples that the executor will process.
 */

import { prisma } from '@farehunter/db'
import { logger } from '@farehunter/core'
import {
  expandDepartureDates,
  buildScanMatrix,
  expandNearbyAirports,
  type DateStrategy,
} from './expander.js'

// How often a specific route should be re-scanned
const SCAN_INTERVAL_MS = parseInt(process.env['SCANNER_INTERVAL_MS'] ?? '14400000', 10)  // 4h default

// How many months ahead to scan for each route
const MONTHS_AHEAD = parseInt(process.env['SCANNER_MONTHS_AHEAD'] ?? '3', 10)

// Max scan matrix size per route (caps API calls)
const MAX_PAIRS_PER_ROUTE = parseInt(process.env['SCANNER_MAX_PAIRS'] ?? '60', 10)

export interface ScanTarget {
  origin:        string
  destination:   string
  departureDate: string
  returnDate?:   string
  /** Source that triggered this target: used for logging */
  triggerSource: 'price_target' | 'watchlist' | 'route'
  priority:      number
}

interface RouteToScan {
  origin:      string
  destination: string
  minNights:   number
  maxNights:   number
  strategy:    DateStrategy
  priority:    number
  source:      ScanTarget['triggerSource']
}

/**
 * Build the full list of ScanTargets for the next scanner cycle.
 * Already-fresh routes are filtered out.
 */
export async function planNextCycle(): Promise<ScanTarget[]> {
  const routes: RouteToScan[] = []

  // ── 1. Price targets ──────────────────────────────────────────────────────
  const priceTargets = await prisma.priceTarget.findMany({
    where: { isActive: true },
    select: {
      originCode:      true,
      destinationCode: true,
      departureDateMin: true,
      departureDateMax: true,
      minTripDays:     true,
      maxTripDays:     true,
    },
  }).catch(() => [])

  for (const pt of priceTargets) {
    routes.push({
      origin:      pt.originCode,
      destination: pt.destinationCode,
      minNights:   pt.minTripDays ?? 2,
      maxNights:   pt.maxTripDays ?? 14,
      strategy:    'all_days',      // price targets get full coverage
      priority:    10,              // highest priority
      source:      'price_target',
    })
  }

  // ── 2. Watchlists ─────────────────────────────────────────────────────────
  const watchlists = await prisma.watchlist.findMany({
    where: { isActive: true, originCode: { not: null }, destinationCode: { not: null } },
    select: { originCode: true, destinationCode: true },
  }).catch(() => [])

  for (const wl of watchlists) {
    if (!wl.originCode || !wl.destinationCode) continue
    routes.push({
      origin:      wl.originCode,
      destination: wl.destinationCode,
      minNights:   2,
      maxNights:   14,
      strategy:    'weekends',   // watchlists get weekend coverage only (cheaper to run)
      priority:    5,
      source:      'watchlist',
    })
  }

  // ── 3. High-priority routes in the route table ────────────────────────────
  const highPriorityRoutes = await prisma.route.findMany({
    where:  { priority: { gte: 2 } },
    select: { originCode: true, destinationCode: true, priority: true },
    orderBy: { priority: 'desc' },
    take:  50,
  }).catch(() => [])

  for (const r of highPriorityRoutes) {
    routes.push({
      origin:      r.originCode,
      destination: r.destinationCode,
      minNights:   2,
      maxNights:   7,
      strategy:    'fridays',
      priority:    r.priority,
      source:      'route',
    })
  }

  if (routes.length === 0) {
    logger.info('planner: no routes to scan')
    return []
  }

  // ── 4. Filter recently-scanned routes ─────────────────────────────────────
  const fresh = await getRecentlyScanedRoutes()
  const toScan = routes.filter(
    (r) => !fresh.has(`${r.origin}:${r.destination}`),
  )

  logger.info(
    { total: routes.length, fresh: routes.length - toScan.length, toScan: toScan.length },
    'planner: route selection',
  )

  // ── 5. Expand each route into scan targets ────────────────────────────────
  const allTargets: ScanTarget[] = []
  const today     = new Date()
  const todayYMD  = today.toISOString().slice(0, 10)
  const endDate   = new Date(today)
  endDate.setUTCMonth(endDate.getUTCMonth() + MONTHS_AHEAD)
  const endYMD    = endDate.toISOString().slice(0, 10)

  for (const route of toScan) {
    const departures = expandDepartureDates({
      fromDate: todayYMD,
      toDate:   endYMD,
      strategy: route.strategy,
    })

    const pairs = buildScanMatrix(departures, route.minNights, route.maxNights)
      .slice(0, MAX_PAIRS_PER_ROUTE)

    for (const pair of pairs) {
      allTargets.push({
        origin:        route.origin,
        destination:   route.destination,
        departureDate: pair.departureDate,
        ...(pair.returnDate && { returnDate: pair.returnDate }),
        triggerSource: route.source,
        priority:      route.priority,
      })
    }

    // Also scan nearby airport alternatives
    const { origins, destinations } = expandNearbyAirports(route.origin, route.destination)
    for (const altOrigin of origins.slice(0, 2)) {  // limit alternatives
      const altPairs = buildScanMatrix(
        expandDepartureDates({ fromDate: todayYMD, toDate: endYMD, strategy: 'fridays' }),
        route.minNights,
        route.maxNights,
      ).slice(0, 10)  // fewer pairs for alternatives

      for (const pair of altPairs) {
        allTargets.push({
          origin:        altOrigin,
          destination:   route.destination,
          departureDate: pair.departureDate,
          ...(pair.returnDate && { returnDate: pair.returnDate }),
          triggerSource: route.source,
          priority:      route.priority - 1,
        })
      }
    }
    for (const altDest of destinations.slice(0, 2)) {
      const altPairs = buildScanMatrix(
        expandDepartureDates({ fromDate: todayYMD, toDate: endYMD, strategy: 'fridays' }),
        route.minNights,
        route.maxNights,
      ).slice(0, 10)

      for (const pair of altPairs) {
        allTargets.push({
          origin:        route.origin,
          destination:   altDest,
          departureDate: pair.departureDate,
          ...(pair.returnDate && { returnDate: pair.returnDate }),
          triggerSource: route.source,
          priority:      route.priority - 1,
        })
      }
    }
  }

  // Sort by priority (highest first), then deduplicate identical targets
  const deduped = deduplicateTargets(allTargets)
  deduped.sort((a, b) => b.priority - a.priority)

  logger.info({ targets: deduped.length }, 'planner: scan matrix built')
  return deduped
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Returns the set of "origin:destination" keys that have been scanned recently
 * and should be skipped this cycle.
 */
async function getRecentlyScanedRoutes(): Promise<Set<string>> {
  const cutoff = new Date(Date.now() - SCAN_INTERVAL_MS)

  const recent = await prisma.fareResult.findMany({
    where:  { fetchedAt: { gte: cutoff } },
    select: { route: { select: { originCode: true, destinationCode: true } } },
    distinct: ['routeId'],
  }).catch(() => [])

  const keys = new Set<string>()
  for (const r of recent) {
    keys.add(`${r.route.originCode}:${r.route.destinationCode}`)
  }
  return keys
}

function deduplicateTargets(targets: ScanTarget[]): ScanTarget[] {
  const seen = new Set<string>()
  return targets.filter((t) => {
    const key = `${t.origin}:${t.destination}:${t.departureDate}:${t.returnDate ?? ''}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
