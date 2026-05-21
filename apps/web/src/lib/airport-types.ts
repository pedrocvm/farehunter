/**
 * AirportOption — the canonical shape returned by /api/airports and consumed
 * by the AirportCombobox component.
 *
 * Deliberately decoupled from both Travelpayouts raw format and the Prisma
 * Airport model so neither leaks into the UI layer.
 */
export type AirportOption = {
  /** Same as iataCode — used as React key and identifier. */
  id: string
  /** Three-letter IATA code, e.g. "LIS". */
  iataCode: string
  /** Full airport name, e.g. "Lisbon Portela Airport". */
  name: string
  /** City name, e.g. "Lisbon". */
  city: string
  /** Country full name, e.g. "Portugal". */
  country: string
  /** ISO 3166-1 alpha-2 country code, e.g. "PT". */
  countryCode: string
  /** Decimal latitude (optional). */
  latitude?: number
  /** Decimal longitude (optional). */
  longitude?: number
  /** IANA timezone identifier, e.g. "Europe/Lisbon". */
  timezone?: string
}
