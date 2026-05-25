// Tipos centrais da camada de dados.
// Componentes de UI importam daqui — nunca o contrário.
// Quando a API real estiver pronta, apenas data.ts muda; os tipos permanecem.

export type DealStatus =
  // Lifecycle (current)
  | 'CANDIDATE'        // freshly discovered, not yet verified at source
  | 'VERIFIED'         // confirmed at source recently
  | 'STALE'            // verification window passed
  | 'EXPIRED'          // confirmed dead at source / timed out
  | 'INCONSISTENT'     // price drifted ≥10% on recheck
  // Legacy / auxiliary (kept for compat)
  | 'ACTIVE'
  | 'UNVERIFIED'
  | 'REVALIDATED'
  | 'POSSIBLE_ERROR'
  | 'LOW_CONFIDENCE'
  | 'NEEDS_REVIEW'

export type Deal = {
  id: string
  origin: string              // IATA code e.g. "GRU"
  destination: string         // IATA code e.g. "MIA"
  originCity?: string         // human-readable city name e.g. "São Paulo"
  destinationCity?: string
  originCountryCode?: string      // ISO 3166-1 alpha-2 e.g. "PT"
  destinationCountryCode?: string
  airline: string
  price: number
  currency: string
  departureAt: string         // ISO 8601
  returnAt?: string | null    // null/ausente = somente ida
  stops: number
  duration?: string | number | null  // minutos (number) ou string formatada
  // Scores opcionais — presentes quando o módulo de scoring processar a oferta
  opportunityScore?: number
  confidenceScore?: number
  personalFitScore?: number
  status?: DealStatus
  cabinClass?: string
  baggage?: string
  /** ISO 8601 — when this price was last fetched from source. Used to show freshness. */
  fetchedAt?: string
  /** ISO 8601 — when this fare expires according to the source. */
  expiresAt?: string
  /** Primary booking URL — Ryanair for FR fares, Skyscanner for TP fares. */
  bookingUrl?: string
  /** Booking URL for the return leg (only present on virtual ROUND_TRIP deals). */
  returnBookingUrl?: string
  /** Direct airline website URL (secondary option — may not be pre-filled with dates). */
  altBookingUrl?: string
  /** IATA airline code, e.g. "UX", "G3". Used for display names and direct links. */
  airlineCode?: string
  /** Source adapter that found this fare: 'ryanair' | 'travelpayouts' | 'mock' etc. */
  source?: string
  /** ONE_WAY or ROUND_TRIP */
  tripType?: string
}
