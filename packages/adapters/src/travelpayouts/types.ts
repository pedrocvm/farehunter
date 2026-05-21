/**
 * Raw types from the Travelpayouts REST API.
 * These are never exported outside the adapter package.
 * Ref: https://support.travelpayouts.com/hc/en-us/articles/203956163
 */

// ─── /v1/prices/cheap ────────────────────────────────────────────────────────

export interface TpCheapTicket {
  price: number
  airline: string
  flight_number: number
  departure_at: string          // ISO datetime
  return_at: string | null      // ISO datetime or null (one-way)
  expires_at: string            // ISO datetime
  number_of_changes: number     // 0 = direct, 1+ = with stops
  found_at: string              // ISO datetime
  duration: number | null       // total flight duration in minutes (outbound)
  duration_to: number | null    // outbound leg duration (newer field)
  duration_back: number | null  // return leg duration
  link: string                  // relative deep-link (prepend https://www.aviasales.com)
  destination: string           // 3-letter IATA city code
  destination_iata: string      // 3-letter airport IATA code
  origin: string                // 3-letter IATA city code
  origin_iata: string           // 3-letter airport IATA code
}

// destination IATA → transfers count → ticket
// (actual API format: 2-level, NOT 3-level as docs suggest)
export type TpCheapData = Record<string, Record<string, TpCheapTicket>>

export interface TpCheapResponse {
  success: boolean
  data: TpCheapData
  currency: string
  error?: string
}

// ─── /v2/prices/latest ───────────────────────────────────────────────────────

export interface TpLatestTicket {
  origin: string
  destination: string
  origin_airport: string
  destination_airport: string
  price: number
  airline: string
  flight_number: string
  departure_at: string
  return_at: string | null
  transfers: number
  return_transfers: number
  duration: number
  duration_to: number
  duration_back: number
  link: string
  found_at: string
  expires_at: string
}

export interface TpLatestResponse {
  success: boolean
  data: TpLatestTicket[]
  currency: string
  error?: string
}

// ─── Config ───────────────────────────────────────────────────────────────────

export interface TravelpayoutsConfig {
  token: string
  marker: string
  baseUrl?: string
  currency?: string   // default: 'usd'
  timeoutMs?: number  // default: 10_000
}
