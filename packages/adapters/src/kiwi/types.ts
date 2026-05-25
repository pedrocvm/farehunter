/**
 * Kiwi.com Tequila API types.
 *
 * Endpoint: GET https://api.tequila.kiwi.com/v2/search
 * Auth:     apikey header (free key from https://tequila.kiwi.com/portal/)
 *
 * Why Kiwi instead of Travelpayouts:
 *   - Kiwi performs *live* multi-source flight search at request time
 *     (not a 48-hour cache like Travelpayouts).
 *   - Returns real airline inventory + virtual interlining suggestions.
 *   - Covers every airline including TAP, LATAM, Iberia (Brazil routes).
 */

export interface KiwiSearchInput {
  fly_from:   string   // IATA origin
  fly_to:     string   // IATA destination
  date_from:  string   // DD/MM/YYYY
  date_to:    string   // DD/MM/YYYY
  return_from?: string
  return_to?:   string
  adults:     number
  curr:       string   // EUR / USD / ...
  limit?:     number
  /** "1" = direct flights only, "2" = up to 1 stop, "3" = up to 2 stops */
  max_stopovers?: number
  /** Comma-separated IATA airline codes to whitelist (e.g. "TP,LA,UX") */
  select_airlines?: string
  /** Comma-separated IATA airline codes to blacklist */
  select_airlines_exclude?: string
}

export interface KiwiFlight {
  id:           string
  flyFrom:      string
  flyTo:        string
  cityFrom:     string
  cityTo:       string
  cityCodeFrom: string
  cityCodeTo:   string
  countryFrom:  { code: string; name: string }
  countryTo:    { code: string; name: string }
  /** Local-time ISO string (eg. "2026-08-15T14:25:00.000Z") */
  local_departure:  string
  local_arrival:    string
  /** UTC ISO string */
  utc_departure:    string
  utc_arrival:      string
  /** Total duration in seconds */
  duration:      { departure: number; return: number; total: number }
  /** Total price in `curr` */
  price:         number
  airlines:      string[]
  /** Direct booking link (kiwi.com or partner) */
  deep_link:     string
  /** Each route segment */
  route:         Array<{
    id:                 string
    flyFrom:            string
    flyTo:              string
    cityFrom:           string
    cityTo:             string
    airline:            string
    flight_no:          number
    local_departure:    string
    local_arrival:      string
    utc_departure:      string
    utc_arrival:        string
    /** 0 = outbound leg, 1 = return leg */
    return:             0 | 1
  }>
}

export interface KiwiSearchResponse {
  search_id:     string
  currency:      string
  fx_rate:       number
  data:          KiwiFlight[]
  _results:      number
}

export interface KiwiConfig {
  /** API key from https://tequila.kiwi.com/portal/ (required) */
  apiKey:    string
  baseUrl?:  string   // default https://api.tequila.kiwi.com
  timeoutMs?: number
  /** Soft cap on results per call (default 30) */
  resultLimit?: number
}
