/**
 * fare-persister.ts
 *
 * Persists a batch of NormalizedFareResult into the database.
 *
 * Strategy:
 * - Airline rows are upserted (created as stubs if unknown) to satisfy FKs.
 * - FareResult rows are upserted on `resultHash` (unique) — re-running a job
 *   never creates duplicates, but does refresh price/status/expiresAt.
 * - FareSegment rows are deleted and re-created on each upsert so we always
 *   have fresh segment data (segments have no independent unique key).
 *
 * Returns a summary of what was written.
 */

import { prisma } from '@farehunter/db'
import { logger } from '@farehunter/core'
import type { NormalizedFareResult } from '@farehunter/core'

export interface PersistSummary {
  upserted: number
  skipped: number
  errors: number
}

/**
 * Ensure all airline codes referenced by the fare batch exist in the DB.
 * Creates minimal stub rows for unknown airlines so FK constraints don't fail.
 */
async function ensureAirlines(codes: string[]): Promise<void> {
  const unique = [...new Set(codes)]
  await Promise.all(
    unique.map((code) =>
      prisma.airline.upsert({
        where: { iataCode: code },
        update: {},
        create: {
          iataCode: code,
          name: code,       // stub — can be enriched later
          isActive: true,
        },
      }),
    ),
  )
}

export async function persistFares(
  fares: NormalizedFareResult[],
  routeId: string,
  jobId: string,
): Promise<PersistSummary> {
  if (fares.length === 0) return { upserted: 0, skipped: 0, errors: 0 }

  // Collect all airline codes we'll need (fare + segment level)
  const airlineCodes = [
    ...fares.map((f) => f.airlineCode),
    ...fares.flatMap((f) => f.segments.map((s) => s.airlineCode)),
  ]
  await ensureAirlines(airlineCodes)

  let upserted = 0
  let skipped = 0
  let errors = 0

  for (const fare of fares) {
    try {
      await prisma.$transaction(async (tx) => {
        // Upsert the FareResult
        const created = await tx.fareResult.upsert({
          where: { resultHash: fare.resultHash },
          update: {
            price: fare.price,
            currency: fare.currency,
            status: fare.status,
            alertLevel: fare.alertLevel,
            expiresAt: fare.expiresAt ? new Date(fare.expiresAt) : null,
            durationMinutes: fare.durationMinutes ?? null,
            layoverMinutes: fare.layoverMinutes ?? null,
            stops: fare.stops,
            deeplink: fare.deeplink ?? null,
            includedBagKg: fare.includedBagKg ?? null,
            taxes: fare.priceBreakdown?.taxes ?? null,
            fees: fare.priceBreakdown?.fees ?? null,
            updatedAt: new Date(),
          },
          create: {
            routeId,
            jobId,
            airlineCode: fare.airlineCode,
            cabinClass: fare.cabinClass,
            tripType: fare.tripType,
            departureAt: new Date(fare.departureAt),
            returnAt: fare.returnAt ? new Date(fare.returnAt) : null,
            durationMinutes: fare.durationMinutes ?? null,
            layoverMinutes: fare.layoverMinutes ?? null,
            stops: fare.stops,
            price: fare.price,
            currency: fare.currency,
            taxes: fare.priceBreakdown?.taxes ?? null,
            fees: fare.priceBreakdown?.fees ?? null,
            includedBagKg: fare.includedBagKg ?? null,
            deeplink: fare.deeplink ?? null,
            status: fare.status,
            alertLevel: fare.alertLevel,
            resultHash: fare.resultHash,
            source: fare.source,
            fetchedAt: new Date(fare.fetchedAt),
            expiresAt: fare.expiresAt ? new Date(fare.expiresAt) : null,
          },
        })

        // Refresh segments: delete old ones, insert new
        await tx.fareSegment.deleteMany({ where: { fareId: created.id } })

        if (fare.segments.length > 0) {
          await tx.fareSegment.createMany({
            data: fare.segments.map((seg) => ({
              fareId: created.id,
              sequence: seg.sequence,
              originCode: seg.originCode,
              destinationCode: seg.destinationCode,
              airlineCode: seg.airlineCode,
              flightNumber: seg.flightNumber ?? null,
              departureAt: new Date(seg.departureAt),
              arrivalAt: new Date(seg.arrivalAt),
              durationMinutes: seg.durationMinutes ?? null,
              cabinClass: seg.cabinClass,
              aircraft: seg.aircraft ?? null,
            })),
          })
        }
      })

      upserted++
    } catch (err) {
      errors++
      logger.warn(
        { err, resultHash: fare.resultHash, route: `${fare.routeOrigin}-${fare.routeDestination}` },
        'fare-persister: failed to upsert fare — skipping',
      )
    }
  }

  if (skipped > 0 || errors > 0) {
    logger.debug({ upserted, skipped, errors }, 'fare-persister: batch complete with issues')
  }

  return { upserted, skipped, errors }
}
