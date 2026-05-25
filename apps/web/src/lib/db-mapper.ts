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
import { buildSkyscannerUrl, buildDirectAirlineUrl } from '@/lib/booking-urls'

// Payload type returned by Prisma when route + airline are included.
export type FareResultRow = FareResult & {
  route:   Route
  airline: Airline
}

// Map Prisma CabinClass enum values to human-readable display strings.
const CABIN_CLASS_LABEL: Record<CabinClass, string> = {
  ECONOMY:         'Economy',
  PREMIUM_ECONOMY: 'Premium Economy',
  BUSINESS:        'Business',
  FIRST:           'First',
}

// ─── Booking URL ──────────────────────────────────────────────────────────────
//
// Source-specific strategy:
//   ryanair      → deeplink stored by the adapter (ryanair.com) — always direct
//   travelpayouts → Skyscanner deeplink (IATA-based, works in PT + BR)
//                   Aviasales is geo-blocked in Portugal and Brazil.
//
// An optional altBookingUrl is also generated — it points directly to the
// airline's own website when we recognise the airline code. This lets the
// user bypass the meta-search entirely if they prefer.

// ─── Main mapper ──────────────────────────────────────────────────────────────

/**
 * Converts a DB fare row to the Deal shape consumed by the frontend.
 *
 * - price Decimal → number (safe for JS since fares won't exceed MAX_SAFE_INTEGER)
 * - DateTime → ISO 8601 string
 * - CabinClass enum → human label
 * - includedBagKg → "N kg" string or undefined
 * - Score fields are only included when non-null (avoids sending `null` over the wire)
 * - airports (optional): when provided, originCity / destinationCity + country codes
 *   are resolved from it in a single batch (no extra DB calls)
 * - bookingUrl: always generated with the Aviasales deep-link format
 */
export function fareResultToDeal(
  fare:     FareResultRow,
  airports?: Map<string, AirportOption>,
): Deal {
  const originAirport = airports?.get(fare.route.originCode)
  const destAirport   = airports?.get(fare.route.destinationCode)

  const originCity      = originAirport?.city
  const destinationCity = destAirport?.city
  const originCC        = originAirport?.countryCode
  const destCC          = destAirport?.countryCode

  // Booking URL depends on source. Direct airline scrapers (Ryanair, Wizz, ...)
  // store a full deep-link to their own booking flow → use that.
  // Meta-sources or scrapers without deep-links → fall back to Skyscanner.
  const directAirlineSources = new Set(['ryanair', 'wizzair', 'tap'])
  const isDirectAirline = directAirlineSources.has(fare.source)

  const bookingUrl: string = isDirectAirline && fare.deeplink
    ? fare.deeplink
    : buildSkyscannerUrl(
        fare.route.originCode,
        fare.route.destinationCode,
        fare.departureAt,
        fare.returnAt ?? null,
      )

  // Direct airline link as secondary option (best-effort, not pre-filled with dates).
  // Only show this when the primary URL ISN'T already the airline's own site.
  const altBookingUrl = !isDirectAirline
    ? buildDirectAirlineUrl(
        fare.airlineCode,
        fare.route.originCode,
        fare.route.destinationCode,
      ) ?? undefined
    : undefined

  return {
    id:          fare.id,
    origin:      fare.route.originCode,
    destination: fare.route.destinationCode,
    ...(originCity      && { originCity }),
    ...(destinationCity && { destinationCity }),
    ...(originCC        && { originCountryCode: originCC }),
    ...(destCC          && { destinationCountryCode: destCC }),
    airline:     fare.airline.name,
    price:       Number(fare.price),
    currency:    fare.currency,
    departureAt: fare.departureAt.toISOString(),
    returnAt:    fare.returnAt?.toISOString() ?? null,
    stops:       fare.stops,
    duration:    fare.durationMinutes ?? null,
    status:      fare.status,
    cabinClass:  CABIN_CLASS_LABEL[fare.cabinClass],
    baggage:     fare.includedBagKg != null ? `${fare.includedBagKg} kg` : undefined,
    fetchedAt:   fare.fetchedAt.toISOString(),
    ...(fare.expiresAt && { expiresAt: fare.expiresAt.toISOString() }),
    bookingUrl,
    ...(altBookingUrl && { altBookingUrl }),
    airlineCode: fare.airlineCode,
    ...(fare.opportunityScore != null && { opportunityScore: fare.opportunityScore }),
    ...(fare.confidenceScore  != null && { confidenceScore:  fare.confidenceScore  }),
    ...(fare.personalFitScore != null && { personalFitScore: fare.personalFitScore }),
    source:   fare.source,
    tripType: fare.tripType,
  }
}
