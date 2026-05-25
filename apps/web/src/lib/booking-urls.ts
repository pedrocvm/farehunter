/**
 * booking-urls.ts
 *
 * Centralised logic for building booking / comparison deeplinks.
 *
 * Strategy per source:
 *   ryanair      → direct Ryanair booking URL (own adapter stores it)
 *   travelpayouts → Skyscanner deeplink (works in PT + BR, shows all airlines)
 *                   + optional direct-airline secondary link
 *
 * Why Skyscanner instead of Aviasales:
 *   Aviasales geo-blocks users in Portugal and Brazil.
 *   Skyscanner is globally available and uses clean IATA-code deeplinks.
 */

// ─── Skyscanner ───────────────────────────────────────────────────────────────

/** YYMMDD used by Skyscanner deeplinks, e.g. 261217 for 2026-12-17 */
function yymmdd(d: Date): string {
  const yy = String(d.getUTCFullYear()).slice(2)
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(d.getUTCDate()).padStart(2, '0')
  return `${yy}${mm}${dd}`
}

/**
 * Builds a Skyscanner flight-search deeplink.
 * Works worldwide — no geo-restrictions for PT or BR users.
 */
export function buildSkyscannerUrl(
  origin:      string,
  destination: string,
  departureAt: Date,
  returnAt:    Date | null,
): string {
  const dep  = yymmdd(departureAt)
  const base = 'https://www.skyscanner.com/transport/flights'

  if (returnAt) {
    const ret = yymmdd(returnAt)
    return `${base}/${origin}/${destination}/${dep}/${ret}/?adults=1&cabinclass=economy&rtn=1`
  }
  return `${base}/${origin}/${destination}/${dep}/?adults=1&cabinclass=economy&rtn=0`
}

// ─── Direct-airline URLs ──────────────────────────────────────────────────────
// Best-effort: when we know the airline we send the user straight to its site.
// Returns null for unknown airlines — callers should fall back to Skyscanner.

type AirlineLinkFn = (origin: string, destination: string) => string

const DIRECT_AIRLINE_URLS: Record<string, AirlineLinkFn> = {
  FR: (o, d) =>
    `https://www.ryanair.com/en/cheap-flights/${o.toLowerCase()}-airport/${d.toLowerCase()}-airport/`,
  TP: () => 'https://www.flytap.com/en/pt/flight-search',
  IB: () => 'https://www.iberia.com/',
  UX: () => 'https://www.aireuropa.com/en/flights',
  VY: () => 'https://www.vueling.com/en',
  U2: () => 'https://www.easyjet.com/en',
  W4: () => 'https://wizzair.com/',
  TK: () => 'https://www.turkishairlines.com/',
  EY: () => 'https://www.etihad.com/en-gb/',
  SK: () => 'https://www.flysas.com/',
  // Brazilian carriers
  G3: () => 'https://www.voegol.com.br/',
  AD: () => 'https://www.voeazul.com.br/',
  LA: () => 'https://www.latam.com/',
  JJ: () => 'https://www.latam.com/',
  // Iberian / Regional
  YU: () => 'https://www.euroatlantic.pt/',
  VR: () => 'https://www.flycaboverde.com/',
  LS: () => 'https://www.jet2.com/',
}

/** Returns a direct airline booking URL, or null when unknown. */
export function buildDirectAirlineUrl(
  airlineCode: string,
  origin:      string,
  destination: string,
): string | null {
  const fn = DIRECT_AIRLINE_URLS[airlineCode.toUpperCase()]
  return fn ? fn(origin, destination) : null
}

// ─── Airline display names ────────────────────────────────────────────────────

export const AIRLINE_DISPLAY_NAMES: Record<string, string> = {
  FR: 'Ryanair',
  TP: 'TAP Air Portugal',
  IB: 'Iberia',
  UX: 'Air Europa',
  VY: 'Vueling',
  U2: 'EasyJet',
  W4: 'Wizz Air',
  TK: 'Turkish Airlines',
  EY: 'Etihad',
  SK: 'SAS',
  G3: 'Gol',
  AD: 'Azul',
  LA: 'LATAM',
  JJ: 'LATAM Brasil',
  YU: 'EuroAtlantic',
  VR: 'Cabo Verde Airlines',
  LS: 'Jet2',
  LH: 'Lufthansa',
  AF: 'Air France',
  KL: 'KLM',
  BA: 'British Airways',
  AZ: 'ITA Airways',
  OS: 'Austrian',
  LX: 'Swiss',
  AY: 'Finnair',
  OU: 'Croatia Airlines',
  PS: 'Ukraine Intl',
  PC: 'Pegasus',
}

/** Returns a human-readable name, falling back to the IATA code. */
export function airlineDisplayName(code: string): string {
  return AIRLINE_DISPLAY_NAMES[code.toUpperCase()] ?? code
}
