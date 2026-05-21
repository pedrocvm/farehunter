import { randomUUID } from 'crypto'
import { ResultHashService } from '@farehunter/core'
import type {
  NormalizedFareResult,
  FareSegment,
  CabinClass,
  TripType,
} from '@farehunter/core'
import type { TpCheapTicket } from './types.js'

const AVIASALES_BASE = 'https://www.aviasales.com'

/** Travelpayouts returns only economy results from /v1/prices/cheap */
const TP_CABIN_CLASS: CabinClass = 'ECONOMY'

/**
 * Normalise any ISO 8601 datetime string (with or without timezone offset) to
 * a UTC ISO string ending in 'Z'.
 *
 * Travelpayouts returns strings like "2026-09-01T13:50:00-03:00" (with offset).
 * Naively appending 'Z' produces an invalid string — we must parse and convert.
 */
function toUtcIso(raw: string): string {
  const d = new Date(raw)
  if (isNaN(d.getTime())) throw new Error(`Invalid datetime from Travelpayouts: ${raw}`)
  return d.toISOString()
}

/**
 * Build synthetic fare segments from a Travelpayouts cheap ticket.
 * The API does not return individual segments, so we synthesise from duration.
 */
function buildSegments(
  ticket: TpCheapTicket,
  origin: string,
  destination: string,
  cabinClass: CabinClass,
  tripType: TripType,
): FareSegment[] {
  const segments: FareSegment[] = []

  const durationMin = ticket.duration_to ?? ticket.duration ?? undefined
  const depAt = toUtcIso(ticket.departure_at)
  const arrAt = durationMin
    ? new Date(new Date(depAt).getTime() + durationMin * 60_000).toISOString()
    : depAt

  segments.push({
    sequence: 0,
    originCode: origin,
    destinationCode: destination,
    airlineCode: ticket.airline,
    flightNumber: ticket.flight_number ? String(ticket.flight_number) : undefined,
    departureAt: depAt,
    arrivalAt: arrAt,
    durationMinutes: durationMin,
    cabinClass,
  })

  if (tripType === 'ROUND_TRIP' && ticket.return_at) {
    const retDep = toUtcIso(ticket.return_at)
    const retDurMin = ticket.duration_back ?? undefined
    const retArr = retDurMin
      ? new Date(new Date(retDep).getTime() + retDurMin * 60_000).toISOString()
      : retDep

    segments.push({
      sequence: 1,
      originCode: destination,
      destinationCode: origin,
      airlineCode: ticket.airline,
      departureAt: retDep,
      arrivalAt: retArr,
      durationMinutes: retDurMin,
      cabinClass,
    })
  }

  return segments
}

/**
 * Map a single Travelpayouts cheap ticket to a NormalizedFareResult.
 *
 * @param ticket      — raw TP ticket entry (does NOT contain origin/destination fields)
 * @param origin      — IATA code from the search input
 * @param destination — IATA code from the response data outer key
 * @param currency    — currency string returned by the TP response (e.g. 'usd')
 * @param adults      — number of adults from the original search input
 * @param source      — adapter name used as `source` for dedup hashing
 */
export function mapCheapTicket(
  ticket: TpCheapTicket,
  origin: string,
  destination: string,
  currency: string,
  adults: number,
  source: string,
): NormalizedFareResult {
  const tripType: TripType = ticket.return_at ? 'ROUND_TRIP' : 'ONE_WAY'
  const stops = ticket.number_of_changes ?? 0

  const depAt = toUtcIso(ticket.departure_at)
  const retAt = ticket.return_at ? toUtcIso(ticket.return_at) : undefined
  const durationMin = ticket.duration_to ?? ticket.duration ?? undefined

  const deeplink = ticket.link
    ? `${AVIASALES_BASE}${ticket.link}`
    : undefined

  const expiresAt = ticket.expires_at
    ? toUtcIso(ticket.expires_at)
    : undefined

  const resultHash = ResultHashService.compute({
    origin,
    destination,
    airlineCode: ticket.airline,
    cabinClass: TP_CABIN_CLASS,
    tripType,
    departureAt: depAt,
    ...(retAt !== undefined && { returnAt: retAt }),
    adults,
    totalPrice: ticket.price,
    source,
  })

  const segments = buildSegments(ticket, origin, destination, TP_CABIN_CLASS, tripType)

  return {
    id: randomUUID(),
    routeOrigin: origin,
    routeDestination: destination,
    airlineCode: ticket.airline,
    cabinClass: TP_CABIN_CLASS,
    tripType,
    departureAt: depAt,
    ...(retAt !== undefined && { returnAt: retAt }),
    durationMinutes: durationMin,
    stops,
    price: ticket.price,
    currency: currency.toUpperCase(),
    status: 'UNVERIFIED',
    alertLevel: 'NORMAL',
    resultHash,
    source,
    fetchedAt: new Date().toISOString(),
    expiresAt,
    deeplink,
    segments,
  }
}
