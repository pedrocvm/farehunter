/**
 * executor.ts
 *
 * Runs a single scan for one (origin, destination, dates) combination
 * across all registered adapters. Collects, deduplicates, scores and
 * persists the results.
 *
 * This is the inner loop of the scanner. The outer loop (scanner.ts)
 * decides WHAT to scan; the executor decides HOW to scan it.
 */

import { prisma } from '@farehunter/db'
import { logger } from '@farehunter/core'
import type { AdapterRegistry, NormalizedFareResult } from '@farehunter/adapters'
import { scoreFare } from '@farehunter/scoring'
import type { ScanTarget } from './planner.js'
import { computeNextVerificationAt, transitionFare } from './lifecycle.js'

export interface ScanResult {
  origin:      string
  destination: string
  departure:   string
  returnDate?: string
  faresFound:  number
  upserted:    number
  errors:      number
  durationMs:  number
}

/**
 * Execute a scan for a single (origin, destination, dates) triple.
 *
 * All registered adapters are queried in parallel (respecting their own
 * internal rate-limiting). Results are deduplicated by resultHash before
 * being written to the DB.
 */
export async function executeScan(
  target:   ScanTarget,
  registry: AdapterRegistry,
): Promise<ScanResult> {
  const start = Date.now()
  const { origin, destination, departureDate, returnDate } = target

  logger.info(
    { origin, destination, departureDate, returnDate },
    'executor: scanning',
  )

  // ── 1. Fan-out across all adapters ────────────────────────────────────────
  const allFares: NormalizedFareResult[] = []

  const adapterResults = await Promise.allSettled(
    registry.getAll().map((adapter) =>
      adapter.search({
        origin,
        destination,
        departureDate,
        returnDate,
        cabinClass: 'ECONOMY',
        passengers: { adults: 1, children: 0, infants: 0 },
      }),
    ),
  )

  for (const result of adapterResults) {
    if (result.status === 'fulfilled') {
      allFares.push(...result.value)
    } else {
      logger.warn({ err: result.reason }, 'executor: adapter search failed')
    }
  }

  if (allFares.length === 0) {
    return { origin, destination, departure: departureDate, ...(returnDate && { returnDate }), faresFound: 0, upserted: 0, errors: 0, durationMs: Date.now() - start }
  }

  // ── 2. Deduplicate by resultHash (adapters may overlap) ───────────────────
  const seen = new Set<string>()
  const unique = allFares.filter((f) => {
    if (seen.has(f.resultHash)) return false
    seen.add(f.resultHash)
    return true
  })

  // ── 3. Ensure all referenced airlines exist (across all fare directions) ───
  const allAirlineCodes = new Set(unique.map((f) => f.airlineCode))
  await Promise.all(
    [...allAirlineCodes].map((code) =>
      prisma.airline.upsert({
        where:  { iataCode: code },
        update: {},
        create: { iataCode: code, name: code, isActive: true },
      }),
    ),
  )

  // ── 4. Group fares by their ACTUAL route direction ─────────────────────────
  // Adapters may return fares for both the outbound (A→B) and return (B→A) leg.
  // Each group needs its own routeId — using the scan-target's routeId for all
  // fares would silently mis-categorise return-leg fares.
  const faresByDirection = new Map<string, typeof unique>()
  for (const fare of unique) {
    const key = `${fare.routeOrigin}:${fare.routeDestination}`
    const bucket = faresByDirection.get(key) ?? []
    bucket.push(fare)
    faresByDirection.set(key, bucket)
  }

  // ── 5. Score + persist each direction group ────────────────────────────────
  let upserted = 0
  let errors   = 0

  for (const [dirKey, fares] of faresByDirection) {
    const [fareOrigin, fareDestination] = dirKey.split(':') as [string, string]

    const { routeId: dirRouteId } = await ensureDependencies(fareOrigin, fareDestination, fares)
    if (!dirRouteId) {
      errors += fares.length
      logger.warn({ origin: fareOrigin, destination: fareDestination }, 'executor: could not upsert route — skipping direction')
      continue
    }

    // Use the departure date of the first fare in this direction for history lookup
    const dirDepartureDate = new Date(fares[0]!.departureAt).toISOString().slice(0, 10)
    const historicalContext = await getHistoricalContext(dirRouteId, dirDepartureDate)

    for (const fare of fares) {
      try {
        const scores      = scoreFare(fare, historicalContext)
        const nextVerify  = computeNextVerificationAt(scores.opportunityScore)

        // Does this resultHash already exist? Discovery becomes a state machine
        // event ("we saw this fare again") rather than a dumb upsert.
        const existing = await prisma.fareResult.findUnique({
          where:  { resultHash: fare.resultHash },
          select: { id: true, status: true, price: true },
        })

        if (existing) {
          // Re-discovery: refresh fetchedAt + scores, but keep lifecycle status
          // intact. The verifier owns transitions to VERIFIED/EXPIRED/INCONSISTENT.
          await prisma.fareResult.update({
            where: { id: existing.id },
            data: {
              price:              fare.price,
              currency:           fare.currency,
              alertLevel:         scores.alertLevel,
              opportunityScore:   scores.opportunityScore,
              confidenceScore:    scores.confidenceScore,
              expiryRiskScore:    scores.expiryRiskScore,
              travelFriction:     scores.travelFriction,
              deeplink:           fare.deeplink ?? null,
              durationMinutes:    fare.durationMinutes ?? null,
              stops:              fare.stops,
              fetchedAt:          new Date(fare.fetchedAt),
              expiresAt:          fare.expiresAt ? new Date(fare.expiresAt) : null,
              nextVerificationAt: nextVerify,
              updatedAt:          new Date(),
              rawPayload:         fare as unknown as object,
            },
          })

          // If the price changed during discovery, classify via the state machine
          // so the audit trail captures it (verifier handles deeper checks).
          if (Number(existing.price) !== fare.price) {
            await transitionFare({
              fareId:           existing.id,
              fromStatus:       existing.status,
              toStatus:         existing.status,
              reason:           `discovery: price changed (€${Number(existing.price).toFixed(2)} → €${fare.price.toFixed(2)})`,
              oldPrice:         Number(existing.price),
              newPrice:         fare.price,
              opportunityScore: scores.opportunityScore,
            })
          }
        } else {
          // Brand-new candidate
          await prisma.fareResult.create({
            data: {
              routeId:            dirRouteId,
              airlineCode:        fare.airlineCode,
              cabinClass:         fare.cabinClass,
              tripType:           fare.tripType,
              departureAt:        new Date(fare.departureAt),
              returnAt:           fare.returnAt ? new Date(fare.returnAt) : null,
              durationMinutes:    fare.durationMinutes ?? null,
              stops:              fare.stops,
              price:              fare.price,
              currency:           fare.currency,
              deeplink:           fare.deeplink ?? null,
              status:             'CANDIDATE',
              alertLevel:         scores.alertLevel,
              opportunityScore:   scores.opportunityScore,
              confidenceScore:    scores.confidenceScore,
              expiryRiskScore:    scores.expiryRiskScore,
              travelFriction:     scores.travelFriction,
              resultHash:         fare.resultHash,
              source:             fare.source,
              fetchedAt:          new Date(fare.fetchedAt),
              expiresAt:          fare.expiresAt ? new Date(fare.expiresAt) : null,
              nextVerificationAt: nextVerify,
              rawPayload:         fare as unknown as object,
              classificationReason: `discovered by ${fare.source} (score ${Math.round(scores.opportunityScore)})`,
            },
          })
        }

        // Write price history for trend tracking
        await writePriceHistory(dirRouteId, fare.price, fare.currency, dirDepartureDate)

        upserted++
      } catch (err) {
        errors++
        logger.warn({ err, resultHash: fare.resultHash }, 'executor: failed to upsert fare')
      }
    }
  }

  logger.info(
    { origin, destination, departureDate, faresFound: allFares.length, unique: unique.length, upserted, errors },
    'executor: scan complete',
  )

  return {
    origin,
    destination,
    departure:  departureDate,
    ...(returnDate && { returnDate }),
    faresFound: allFares.length,
    upserted,
    errors,
    durationMs: Date.now() - start,
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function ensureDependencies(
  origin:      string,
  destination: string,
  _fares:      NormalizedFareResult[],
): Promise<{ routeId: string | null }> {
  // Ensure both airports exist
  for (const code of [origin, destination]) {
    await prisma.airport.upsert({
      where:  { iataCode: code },
      update: {},
      create: {
        iataCode:    code,
        name:        code,
        city:        code,
        country:     '',
        countryCode: '',
        timezone:    'UTC',
      },
    })
  }

  try {
    const route = await prisma.route.upsert({
      where:  { originCode_destinationCode: { originCode: origin, destinationCode: destination } },
      update: {},
      create: { originCode: origin, destinationCode: destination, priority: 1 },
    })
    return { routeId: route.id }
  } catch {
    return { routeId: null }
  }
}

async function getHistoricalContext(
  routeId:       string,
  departureDate: string,
): Promise<{ historicalAvg: number | null; historicalCount: number }> {
  const month = departureDate.slice(0, 7)   // "YYYY-MM"

  const rows = await prisma.priceHistory.findMany({
    where:  { routeId, departureMonth: month },
    select: { price: true },
  }).catch(() => [])

  if (rows.length === 0) return { historicalAvg: null, historicalCount: 0 }

  const avg = rows.reduce((sum, r) => sum + Number(r.price), 0) / rows.length
  return { historicalAvg: avg, historicalCount: rows.length }
}

async function writePriceHistory(
  routeId:       string,
  price:         number,
  currency:      string,
  departureDate: string,
): Promise<void> {
  const month = departureDate.slice(0, 7)
  try {
    await prisma.priceHistory.create({
      data: {
        routeId,
        price,
        currency,
        departureMonth: month,
        recordedAt:     new Date(),
      },
    })
  } catch {
    // Duplicate or constraint error — ignore, history is best-effort
  }
}
