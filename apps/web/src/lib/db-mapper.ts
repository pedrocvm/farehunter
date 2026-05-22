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
// Primary: uses the `deeplink` stored in the DB — the exact Aviasales URL
// returned by Travelpayouts when the fare was first discovered. This ensures
// the user lands on the same search that produced the price, minimising mismatch.
//
// Fallback (deeplink is null): generates an Aviasales search URL for the route
// and date. Aviasales is the correct platform since all prices come from TP.
//
// The MARKER is read server-side only — it never reaches the client as an
// env variable, but it IS embedded in the booking URL stored in the Deal
// object (which is serialised into the RSC payload). The marker is an
// affiliate identifier designed to appear in URLs; the real secret is the
// API TOKEN which is never included here.

const MARKER = process.env['TRAVELPAYOUTS_MARKER']

const AVIASALES_BASE = 'https://www.aviasales.com'

/** DDMM format used by Aviasales search URLs, e.g. 1811 for Nov 18 */
function ddmm(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, '0')
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
  return `${dd}${mm}`
}

/**
 * Fallback booking URL — Aviasales flight search for route + dates.
 * Used only when the fare has no stored deeplink.
 * Optionally wrapped via tp.media affiliate redirect when MARKER is set.
 */
function buildFallbackUrl(
  origin:      string,
  destination: string,
  departureAt: Date,
  returnAt:    Date | null,
): string {
  // Format: /search/OPO1811REC1           (one-way)
  //         /search/OPO1811REC1REC3011OPO1 (round-trip)
  let path = `${origin}${ddmm(departureAt)}${destination}1`
  if (returnAt) path += `${destination}${ddmm(returnAt)}${origin}1`

  const base = `${AVIASALES_BASE}/search/${path}`
  if (!MARKER) return base
  return `https://tp.media/r?marker=${MARKER}&p=4114&u=${encodeURIComponent(base)}`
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

  // Booking URL: prefer the exact deeplink stored from source (Aviasales/TP).
  // Fall back to a generated Aviasales search URL only when deeplink is absent.
  const bookingUrl = fare.deeplink
    ?? buildFallbackUrl(
         fare.route.originCode,
         fare.route.destinationCode,
         fare.departureAt,
         fare.returnAt ?? null,
       )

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
    ...(fare.opportunityScore != null && { opportunityScore: fare.opportunityScore }),
    ...(fare.confidenceScore  != null && { confidenceScore:  fare.confidenceScore  }),
    ...(fare.personalFitScore != null && { personalFitScore: fare.personalFitScore }),
  }
}
