/**
 * Wizz Air public API types.
 *
 * Endpoint: POST https://be.wizzair.com/{version}/Api/asset/farechart
 *
 * Request payload:
 *   {
 *     "isRescueFare": false,
 *     "adultCount": 1, "childCount": 0,
 *     "dayInterval": 7,            // ± days around `date` (max 10)
 *     "wdc": false, "isFlightChange": false,
 *     "flightList": [
 *       { "departureStation": "OPO", "arrivalStation": "BUD", "date": "2026-06-15T00:00:00" }
 *     ]
 *   }
 *
 * Response shape:
 *   {
 *     "outboundFlights": [WizzFareEntry],
 *     "returnFlights": []   // populated only when flightList has both legs
 *   }
 */

export interface WizzFareEntry {
  departureStation: string
  arrivalStation:   string
  /** "price" = real fare available; "noData" = nothing on that day */
  priceType: 'price' | 'noData' | string
  price: {
    amount:                 number
    currencyCode:           string  // "EUR" | "HUF" | "PLN" | "GBP" ...
    exchangedAmount:        number | null
    exchangedCurrencyCode:  string | null
  }
  date:           string   // "2026-06-08T00:00:00"
  classOfService: string | null
  hasMacFlight:   boolean
}

export interface WizzFarechartResponse {
  outboundFlights: WizzFareEntry[]
  returnFlights?:  WizzFareEntry[]
}

export interface WizzConfig {
  /** Override the API base path (default: production) */
  baseUrl?:       string
  /** Override the API version segment (default: '28.10.0') */
  apiVersion?:    string
  /** Request timeout (default 12 000 ms) */
  timeoutMs?:     number
  /** Delay between calls to be polite (default 350 ms) */
  requestDelayMs?: number
  /** How many ±days per request — max 10 enforced by API (default 7) */
  dayInterval?:   number
}
