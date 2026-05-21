/**
 * Maps a Prisma FareResult (with route + airline eager-loaded) to the
 * frontend Deal shape defined in @/lib/types.
 *
 * This is the single source of truth for the DB→API response transformation.
 * Keep it pure and side-effect-free so it can be unit-tested in isolation.
 */

import type { FareResult, Route, Airline, CabinClass } from '@farehunter/db'
import type { AirportOption } from '@/lib/airport-types'
import type { Deal } from '@/lib/types'

// Payload type returned by Prisma when route + airline are included.
export type FareResultRow = FareResult & {
  route: Route
  airline: Airline
}

// Map Prisma CabinClass enum values to human-readable display strings.
const CABIN_CLASS_LABEL: Record<CabinClass, string> = {
  ECONOMY: 'Economy',
  PREMIUM_ECONOMY: 'Premium Economy',
  BUSINESS: 'Business',
  FIRST: 'First',
}

/**
 * Converts a DB fare row to the Deal shape consumed by the frontend.
 *
 * - price Decimal → number (safe for JS since fares won't exceed MAX_SAFE_INTEGER)
 * - DateTime → ISO 8601 string
 * - CabinClass enum → human label
 * - includedBagKg → "N kg" string or undefined
 * - Score fields are only included when non-null (avoids sending `null` over the wire)
 * - airports (optional): when provided, originCity / destinationCity are resolved from it
 */
export function fareResultToDeal(
  fare: FareResultRow,
  airports?: Map<string, AirportOption>,
): Deal {
  const originCity      = airports?.get(fare.route.originCode)?.city
  const destinationCity = airports?.get(fare.route.destinationCode)?.city

  return {
    id: fare.id,
    origin: fare.route.originCode,
    destination: fare.route.destinationCode,
    ...(originCity      && { originCity }),
    ...(destinationCity && { destinationCity }),
    airline: fare.airline.name,
    price: Number(fare.price),
    currency: fare.currency,
    departureAt: fare.departureAt.toISOString(),
    returnAt: fare.returnAt?.toISOString() ?? null,
    stops: fare.stops,
    duration: fare.durationMinutes ?? null,
    status: fare.status,          // FareStatus and DealStatus share identical string values
    cabinClass: CABIN_CLASS_LABEL[fare.cabinClass],
    baggage: fare.includedBagKg != null ? `${fare.includedBagKg} kg` : undefined,
    ...(fare.opportunityScore != null && { opportunityScore: fare.opportunityScore }),
    ...(fare.confidenceScore  != null && { confidenceScore:  fare.confidenceScore  }),
    ...(fare.personalFitScore != null && { personalFitScore: fare.personalFitScore }),
  }
}
