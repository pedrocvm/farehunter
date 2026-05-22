// Tipos centrais da camada de dados.
// Componentes de UI importam daqui — nunca o contrário.
// Quando a API real estiver pronta, apenas data.ts muda; os tipos permanecem.

export type DealStatus =
  | 'ACTIVE'
  | 'EXPIRED'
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
  /** Affiliate booking URL — opens Aviasales with the exact fare deep-link from source. */
  bookingUrl?: string
}
