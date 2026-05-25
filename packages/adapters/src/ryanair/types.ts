/**
 * Raw types from the Ryanair public Fare Finder API.
 * Endpoint: GET https://www.ryanair.com/api/farfnd/v4/oneWayFares
 *
 * Actual response shape (verified 2026-05):
 *   {
 *     arrivalAirportCategories: null,
 *     fares: [{ outbound: RyanairOutboundFare, summary: ... }],
 *     nextPage: ...,
 *     size: number
 *   }
 *
 * No authentication required. Returns available fares for the given route
 * and date window. One-way only — callers combine outbound + inbound queries
 * to emulate round trips.
 */

export interface RyanairPrice {
  value: number
  currencyCode: string    // e.g. "EUR"
  currencySymbol?: string
  valueMainUnit?: string
  valueFractionalUnit?: string
}

/** A single one-way fare from the Ryanair API */
export interface RyanairOutboundFare {
  /** ISO datetime of departure (local airport time, no TZ offset) e.g. "2026-07-14T21:30:00" */
  departureDate: string
  /** ISO datetime of arrival (local airport time, no TZ offset) */
  arrivalDate: string
  price: RyanairPrice
  /** Ryanair flight number, e.g. "FR5483" */
  flightNumber?: string
  /** Composite key used internally by Ryanair */
  flightKey?: string
  previousPrice?: unknown
  priceUpdated?: unknown
  departureAirport?: { iataCode: string; name?: string }
  arrivalAirport?: { iataCode: string; name?: string }
}

/** One entry in the top-level fares array */
export interface RyanairFareEntry {
  outbound: RyanairOutboundFare
  summary?: unknown
}

/** Top-level API response */
export interface RyanairOneWayResponse {
  fares: RyanairFareEntry[]
  arrivalAirportCategories?: unknown
  nextPage?: unknown
  size?: number
}

export interface RyanairConfig {
  /**
   * How many months ahead to scan when a single departure date is provided.
   * Default: 1 (just the month of the requested date).
   * Set to 6 to scan the next 6 months.
   */
  calendarMonths?: number
  /** Request timeout in ms. Default: 12_000 */
  timeoutMs?: number
  /** Delay between consecutive API requests in ms. Default: 400 */
  requestDelayMs?: number
  /** Base URL override for testing */
  baseUrl?: string
}
