/**
 * TAP Air Portugal — public best-price calendar API.
 *
 * Endpoint: POST https://www.flytap.com/api/calendar?functionName=calendar
 *
 * Request payload:
 *   {
 *     "cabinClass":   "E",     // E = Economy, C = Business
 *     "destination":  "REC",   // IATA
 *     "market":       "PT",    // 2-letter market (PT, BR, US, ...)
 *     "month":        "11",    // 1-12 (string, not zero-padded)
 *     "origin":       "OPO",   // IATA
 *     "paxType":      "ADT",
 *     "payWithMiles": false,
 *     "starAlliance": false,
 *     "tripType":     "O",     // O = one-way, R = round-trip
 *     "year":         "2026"
 *   }
 *
 * Auth required: none. No cookies. No Cloudflare challenge.
 */

export interface TapCalendarRequest {
  cabinClass:   'E' | 'C'
  destination:  string
  market:       string
  month:        string   // "1" .. "12"
  origin:       string
  paxType:      'ADT'
  payWithMiles: boolean
  starAlliance: boolean
  tripType:     'O' | 'R'
  year:         string   // "2026"
}

export interface TapCalendarEntry {
  arrivalAirport:   string
  bestTotalPrice:   number
  bestTotalMiles:   number
  cabinClass:       string
  currency:         string
  departureAirport: string
  departureDate:    string   // ISO datetime "2026-11-01T00:00:00"
  insertionDate:    string
  market:           string
  tripType:         string
  monthlyMinimum:   boolean
  monthlyMaximum:   boolean
  starAlliance:     boolean
  soldOut:          boolean
  noFlights:        boolean
}

export interface TapCalendarResponse {
  data: {
    bestPriceForDates: TapCalendarEntry[]
  }
}

export interface TapConfig {
  baseUrl?:        string   // default https://www.flytap.com
  market?:         string   // default 'PT'
  timeoutMs?:      number   // default 12 000
  requestDelayMs?: number   // default 350
}
