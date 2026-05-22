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
// Generates a Skyscanner deep-link (global coverage, no loading errors).
// Format:  https://www.skyscanner.com/transport/flights/{FROM}/{TO}/{YYMMDD}/
//          or …/{YYMMDD_DEP}/{YYMMDD_RET}/ for round trips.
//
// Optionally wrapped via tp.media redirect when TRAVELPAYOUTS_MARKER is set
// (Skyscanner program ID 9140 on Travelpayouts).
//
// The MARKER is read server-side only — it never reaches the client as an
// env variable, but it IS embedded in the booking URL stored in the Deal
// object (which is serialised into the RSC payload). The marker is an
// affiliate identifier designed to appear in URLs; the real secret is the
// API TOKEN which is never included here.

const MARKER = process.env['TRAVELPAYOUTS_MARKER']

/** YYMMDD format required by Skyscanner deep links, e.g. 261118 for 2026-11-18 */
function yymmdd(d: Date): string {
  const yy = String(d.getUTCFullYear()).slice(-2)
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(d.getUTCDate()).padStart(2, '0')
  return `${yy}${mm}${dd}`
}

function buildBookingUrl(
  origin:      string,
  destination: string,
  departureAt: Date,
  returnAt:    Date | null,
): string {
  // One-way:    /transport/flights/OPO/REC/261118/
  // Round-trip: /transport/flights/OPO/REC/261118/261130/
  const depPart = yymmdd(departureAt)
  const retPart = returnAt ? `${yymmdd(returnAt)}/` : ''
  const base = `https://www.skyscanner.com/transport/flights/${origin}/${destination}/${depPart}/${retPart}?currency=EUR&locale=pt-BR&market=PT`

  if (!MARKER) return base

  // Skyscanner program on Travelpayouts = 9140
  return `https://tp.media/r?marker=${MARKER}&p=9140&u=${encodeURIComponent(base)}`
}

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
    bookingUrl:  buildBookingUrl(
      fare.route.originCode,
      fare.route.destinationCode,
      fare.departureAt,
      fare.returnAt ?? null,
    ),
    ...(fare.opportunityScore != null && { opportunityScore: fare.opportunityScore }),
    ...(fare.confidenceScore  != null && { confidenceScore:  fare.confidenceScore  }),
    ...(fare.personalFitScore != null && { personalFitScore: fare.personalFitScore }),
  }
}
