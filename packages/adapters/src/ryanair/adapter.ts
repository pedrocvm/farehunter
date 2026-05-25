/**
 * RyanairFareAdapter
 *
 * Queries Ryanair's public Fare Finder API to discover cheap fares.
 *
 * Strategy — "aggressive calendar scan":
 *   Instead of querying a single departure date (like the Travelpayouts adapter),
 *   this adapter scans the FULL MONTH(s) surrounding the requested date and returns
 *   ALL available fares. A single search call may return up to 30 fares (one per day).
 *
 *   When used by the Scanner, this naturally surfaces the cheapest days on the
 *   calendar — exactly the "find deals before others" behavior we want.
 *
 * Limitations:
 *   - Economy only (Ryanair is essentially single-class)
 *   - Routes must be operated by Ryanair — unknown routes return []
 *   - Ryanair sells one-way fares; ROUND_TRIP is emulated as two ONE_WAY results
 *   - No auth required, but respects rate limiting via configurable delay
 *
 * Confidence: HIGH — prices come directly from Ryanair's own API, not a cache.
 */

import { randomUUID } from 'crypto'
import { logger } from '@farehunter/core'
import { ResultHashService } from '@farehunter/core'
import type {
  AirlineAdapter,
  AdapterHealthResult,
  FlightSearchInput,
  NormalizedFareResult,
} from '@farehunter/core'
import { AdapterError } from '../errors.js'
import type { RyanairConfig, RyanairOutboundFare, RyanairOneWayResponse } from './types.js'

const DEFAULT_BASE_URL       = 'https://www.ryanair.com'
const DEFAULT_TIMEOUT_MS     = 12_000
const DEFAULT_DELAY_MS       = 400
const DEFAULT_CALENDAR_MONTHS = 1

const RYANAIR_AIRLINE_CODE = 'FR'

/** Ryanair booking deep-link — opens the seat-selection flow for a specific date + route */
function buildDeeplink(
  origin: string,
  destination: string,
  dateOut: string,   // YYYY-MM-DD
  adults: number,
): string {
  const params = new URLSearchParams({
    adults:              String(adults),
    teens:               '0',
    children:            '0',
    infants:             '0',
    dateOut,
    dateIn:              '',
    isConnectedFlight:   'false',
    isReturn:            'false',
    discount:            '0',
    promoCode:           '',
    originIata:          origin,
    destinationIata:     destination,
  })
  return `https://www.ryanair.com/gb/en/trip/flights/select?${params.toString()}`
}

/** Returns the first day of the month N months ahead of `base` */
function monthStart(base: Date, offsetMonths: number): Date {
  const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + offsetMonths, 1))
  return d
}

/** Returns the last day of the month */
function monthEnd(base: Date): Date {
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0))
}

function toYMD(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/** Sleep helper for rate-limit compliance */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export class RyanairFareAdapter implements AirlineAdapter {
  readonly name = 'ryanair'

  private readonly baseUrl: string
  private readonly timeoutMs: number
  private readonly requestDelayMs: number
  private readonly calendarMonths: number

  constructor(config: RyanairConfig = {}) {
    this.baseUrl        = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '')
    this.timeoutMs      = config.timeoutMs      ?? DEFAULT_TIMEOUT_MS
    this.requestDelayMs = config.requestDelayMs ?? DEFAULT_DELAY_MS
    this.calendarMonths = config.calendarMonths ?? DEFAULT_CALENDAR_MONTHS
  }

  /**
   * Search for cheap Ryanair fares on a route.
   *
   * Behaviour:
   *  - Queries the full month(s) containing `input.departureDate`
   *  - Returns ALL available (non-sold-out) fares, not just the cheapest day
   *  - If `input.returnDate` is provided, also queries the return leg and
   *    appends those results as separate ONE_WAY fares
   *
   * Callers should use this via the Scanner, which aggregates results across
   * multiple adapters and date windows.
   */
  async search(input: FlightSearchInput): Promise<NormalizedFareResult[]> {
    if (input.cabinClass !== 'ECONOMY') {
      // Ryanair is effectively economy-only
      return []
    }

    const baseDate = new Date(input.departureDate + 'T00:00:00Z')
    const adults   = input.passengers.adults

    const results: NormalizedFareResult[] = []

    // ── Scan calendar months for the outbound leg ────────────────────────────
    for (let m = 0; m < this.calendarMonths; m++) {
      const from = monthStart(baseDate, m)
      const to   = monthEnd(from)

      const fares = await this.fetchOneWayFares(
        input.origin,
        input.destination,
        toYMD(from),
        toYMD(to),
        adults,
      )

      for (const f of fares) {
        const norm = this.normalizeFare(f, input.origin, input.destination, adults)
        if (norm) results.push(norm)
      }

      if (m < this.calendarMonths - 1) await delay(this.requestDelayMs)
    }

    // ── If return date given, also scan the return leg (separate one-ways) ──
    if (input.returnDate) {
      const retBase = new Date(input.returnDate + 'T00:00:00Z')
      await delay(this.requestDelayMs)

      const retFares = await this.fetchOneWayFares(
        input.destination,  // reversed!
        input.origin,
        toYMD(monthStart(retBase, 0)),
        toYMD(monthEnd(retBase)),
        adults,
      )

      for (const f of retFares) {
        const norm = this.normalizeFare(f, input.destination, input.origin, adults)
        if (norm) results.push(norm)
      }
    }

    logger.debug(
      { adapter: this.name, route: `${input.origin}-${input.destination}`, count: results.length },
      'RyanairFareAdapter.search complete',
    )

    return results.sort((a, b) => a.price - b.price)
  }

  async healthCheck(): Promise<AdapterHealthResult> {
    const start = Date.now()
    // Probe with a well-known busy Ryanair route (DUB→STN) for current month
    const now  = new Date()
    const from = toYMD(monthStart(now, 0))
    const to   = toYMD(monthEnd(now))

    try {
      await this.fetchOneWayFares('DUB', 'STN', from, to, 1)
      return { isHealthy: true, responseMs: Date.now() - start }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      return { isHealthy: false, responseMs: Date.now() - start, error: message }
    }
  }

  // ─── Private ───────────────────────────────────────────────────────────────

  /**
   * Calls the Ryanair Fare Finder API for a date window.
   * Returns an empty array for routes Ryanair doesn't operate (404).
   */
  private async fetchOneWayFares(
    origin:      string,
    destination: string,
    dateFrom:    string,
    dateTo:      string,
    adults:      number,
  ): Promise<RyanairOutboundFare[]> {
    const params = new URLSearchParams({
      departureAirportIataCode:  origin,
      arrivalAirportIataCode:    destination,
      outboundDepartureDateFrom: dateFrom,
      outboundDepartureDateTo:   dateTo,
      language:                  'en',
      market:                    'en-gb',
      adt:                       String(adults),
      chd:                       '0',
      inf:                       '0',
    })

    const url = `${this.baseUrl}/api/farfnd/v4/oneWayFares?${params.toString()}`
    logger.debug({ adapter: this.name, url }, 'RyanairFareAdapter: fetching')

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)

    let res: Response
    try {
      res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; FareHunter/1.0)',
          'Accept':     'application/json',
        },
        signal: controller.signal,
      })
    } catch (err) {
      clearTimeout(timer)
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AdapterError(
          `Ryanair request timed out after ${this.timeoutMs}ms`,
          this.name,
          'TIMEOUT',
          err,
        )
      }
      throw new AdapterError(
        `Ryanair network error: ${err instanceof Error ? err.message : String(err)}`,
        this.name,
        'NETWORK_ERROR',
        err instanceof Error ? err : undefined,
      )
    } finally {
      clearTimeout(timer)
    }

    // 404 = route not operated by Ryanair — treat as empty, not an error
    if (res.status === 404) {
      logger.debug(
        { adapter: this.name, origin, destination },
        'RyanairFareAdapter: route not found (404) — Ryanair does not operate this route',
      )
      return []
    }

    if (res.status === 429) {
      throw new AdapterError('Rate limited by Ryanair', this.name, 'RATE_LIMITED')
    }

    if (!res.ok) {
      throw new AdapterError(
        `Ryanair HTTP ${res.status}: ${res.statusText}`,
        this.name,
        'NETWORK_ERROR',
      )
    }

    const json = await res.json() as RyanairOneWayResponse

    // API returns { fares: [{ outbound: {...} }] } — extract the outbound objects
    return (json.fares ?? []).map((entry) => entry.outbound)
  }

  /**
   * Map a raw Ryanair fare to our NormalizedFareResult shape.
   * Returns null for sold-out or unavailable fares.
   */
  private normalizeFare(
    fare:        RyanairOutboundFare,
    origin:      string,
    destination: string,
    adults:      number,
  ): NormalizedFareResult | null {
    if (!fare.price?.value || fare.price.value <= 0) return null

    const depAt = this.parseRyanairDatetime(fare.departureDate)
    const arrAt = this.parseRyanairDatetime(fare.arrivalDate)

    if (!depAt || !arrAt) return null

    // Estimate duration from departure → arrival
    const durationMinutes = Math.round((arrAt.getTime() - depAt.getTime()) / 60_000)
    const validDuration   = durationMinutes > 0 && durationMinutes < 1440 ? durationMinutes : undefined

    const flightNumber = fare.flightNumber?.replace(/\s+/g, '') ?? undefined

    const resultHash = ResultHashService.compute({
      origin,
      destination,
      airlineCode:  RYANAIR_AIRLINE_CODE,
      cabinClass:   'ECONOMY',
      tripType:     'ONE_WAY',
      departureAt:  depAt.toISOString(),
      adults,
      totalPrice:   fare.price.value,
      source:       this.name,
    })

    // Use date portion of departureDate for deeplink (YYYY-MM-DD)
    const dateOut = fare.departureDate.slice(0, 10)
    const deeplink = buildDeeplink(origin, destination, dateOut, adults)
    const fetchedAt = new Date().toISOString()

    return {
      id:           randomUUID(),
      routeOrigin:  origin,
      routeDestination: destination,
      airlineCode:  RYANAIR_AIRLINE_CODE,
      cabinClass:   'ECONOMY',
      tripType:     'ONE_WAY',
      departureAt:  depAt.toISOString(),
      stops:        0,   // Ryanair is always direct
      price:        fare.price.value,
      currency:     fare.price.currencyCode ?? 'EUR',
      deeplink,
      status:       'ACTIVE',   // direct from source = treat as active
      alertLevel:   'NORMAL',
      resultHash,
      source:       this.name,
      fetchedAt,
      segments: [
        {
          sequence:       0,
          originCode:     origin,
          destinationCode: destination,
          airlineCode:    RYANAIR_AIRLINE_CODE,
          ...(flightNumber && { flightNumber }),
          departureAt:    depAt.toISOString(),
          arrivalAt:      arrAt.toISOString(),
          ...(validDuration !== undefined && { durationMinutes: validDuration }),
          cabinClass:     'ECONOMY',
        },
      ],
      ...(validDuration !== undefined && { durationMinutes: validDuration }),
    }
  }

  /**
   * Ryanair returns datetimes as local time without timezone offset.
   * We parse them as UTC (Ryanair schedules are always in local airport time,
   * but for price-finding purposes UTC is close enough and consistent).
   */
  private parseRyanairDatetime(isoLocal: string): Date | null {
    if (!isoLocal) return null

    // "2026-07-14T21:30:00" → treat as UTC (Ryanair returns local time, no offset)
    const normalized = isoLocal.endsWith('Z') ? isoLocal : isoLocal + 'Z'
    const d = new Date(normalized)
    return isNaN(d.getTime()) ? null : d
  }
}
