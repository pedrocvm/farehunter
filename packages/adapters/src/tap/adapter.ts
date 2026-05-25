/**
 * TapFareAdapter
 *
 * Direct fetch-based scraper of TAP Air Portugal's best-price calendar API.
 *
 *   POST https://www.flytap.com/api/calendar?functionName=calendar
 *
 * No auth, no cookies, no Cloudflare challenge — TAP exposes their fare
 * calendar publicly to power the date-picker on their booking page. We
 * call it directly, in batches of one (origin, destination, month).
 *
 * Coverage:
 *   - LIS ↔ Brazil (GRU, GIG, FOR, REC, SSA, BSB, NAT, BEL, POA, CWB, CNF)
 *   - OPO ↔ Brazil (limited — usually via LIS connection)
 *   - LIS ↔ Africa (LAD, MPM, BJL, DKR, ACC, ABJ, SID, ...)
 *   - LIS ↔ North America (JFK, EWR, BOS, MIA, YYZ, IAD)
 *   - OPO ↔ LIS (domestic gateway)
 *
 * The endpoint returns the *cheapest fare for each day* of the month
 * across all available TAP itineraries (direct + with stops). Multi-leg
 * paths are flattened into a single price per date.
 */

import { randomUUID } from 'crypto'
import { ResultHashService, logger } from '@farehunter/core'
import type {
  AirlineAdapter,
  AdapterHealthResult,
  FlightSearchInput,
  NormalizedFareResult,
  CabinClass,
  TripType,
} from '@farehunter/core'
import { AdapterError } from '../errors.js'
import type { TapCalendarRequest, TapCalendarResponse, TapCalendarEntry, TapConfig } from './types.js'

const DEFAULT_BASE_URL  = 'https://www.flytap.com'
const DEFAULT_MARKET    = 'PT'
const DEFAULT_TIMEOUT   = 12_000
const DEFAULT_DELAY_MS  = 350

const TAP_AIRLINE_CODE: string = 'TP'

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

function buildDeeplink(origin: string, destination: string, dateYMD: string, adults: number, oneWay: boolean): string {
  // Pre-fills the TAP booking flow with the search
  const tripType = oneWay ? 'OW' : 'RT'
  return `https://www.flytap.com/en-pt/?origin=${origin}&destination=${destination}&departureDate=${dateYMD}&adults=${adults}&tripType=${tripType}`
}

export class TapFareAdapter implements AirlineAdapter {
  readonly name = 'tap'

  private readonly baseUrl:        string
  private readonly market:         string
  private readonly timeoutMs:      number
  private readonly requestDelayMs: number

  constructor(config: TapConfig = {}) {
    this.baseUrl        = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '')
    this.market         = config.market ?? DEFAULT_MARKET
    this.timeoutMs      = config.timeoutMs ?? DEFAULT_TIMEOUT
    this.requestDelayMs = config.requestDelayMs ?? DEFAULT_DELAY_MS
  }

  async search(input: FlightSearchInput): Promise<NormalizedFareResult[]> {
    if (input.cabinClass !== 'ECONOMY') return []   // TAP exposes only Economy via this endpoint

    const adults  = input.passengers.adults
    const oneWay  = !input.returnDate
    const base    = new Date(input.departureDate + 'T00:00:00Z')

    // Query the centre month + next month (one call each) so a search near
    // a month boundary still finds fares in both halves.
    const months: Array<{ year: number; month: number }> = [
      { year: base.getUTCFullYear(),     month: base.getUTCMonth() + 1 },
      { year: base.getUTCFullYear(),     month: base.getUTCMonth() + 2 },
    ]
    // Wrap year for December
    for (const m of months) {
      if (m.month > 12) { m.month -= 12; m.year += 1 }
    }

    const results: NormalizedFareResult[] = []
    const seen = new Set<string>()

    for (let i = 0; i < months.length; i++) {
      const { year, month } = months[i]!
      const entries = await this.fetchCalendar({
        cabinClass:   'E',
        destination:  input.destination,
        market:       this.market,
        month:        String(month),
        origin:       input.origin,
        paxType:      'ADT',
        payWithMiles: false,
        starAlliance: false,
        tripType:     oneWay ? 'O' : 'R',
        year:         String(year),
      }).catch((err) => {
        logger.warn({ err: err instanceof Error ? err.message : String(err), adapter: this.name, route: `${input.origin}-${input.destination}`, year, month }, 'tap: fetch failed')
        return [] as TapCalendarEntry[]
      })

      for (const e of entries) {
        if (e.soldOut || e.noFlights) continue
        if (!e.bestTotalPrice || e.bestTotalPrice <= 0) continue
        if (e.currency !== 'EUR') continue

        const dateKey = e.departureDate.slice(0, 10)
        if (seen.has(dateKey)) continue
        seen.add(dateKey)

        const norm = this.normalise(e, oneWay, adults)
        if (norm) results.push(norm)
      }

      if (i < months.length - 1) await delay(this.requestDelayMs)
    }

    logger.debug({ adapter: this.name, route: `${input.origin}-${input.destination}`, count: results.length }, 'TapFareAdapter.search complete')
    return results.sort((a, b) => a.price - b.price)
  }

  async healthCheck(): Promise<AdapterHealthResult> {
    const start = Date.now()
    try {
      // LIS→GRU next month — TAP's flagship route, always populated
      const next = new Date()
      next.setUTCMonth(next.getUTCMonth() + 1)
      const entries = await this.fetchCalendar({
        cabinClass: 'E', destination: 'GRU', market: this.market,
        month: String(next.getUTCMonth() + 1), origin: 'LIS',
        paxType: 'ADT', payWithMiles: false, starAlliance: false,
        tripType: 'O', year: String(next.getUTCFullYear()),
      })
      return { isHealthy: entries.length > 0, responseMs: Date.now() - start }
    } catch (err) {
      return { isHealthy: false, responseMs: Date.now() - start, error: err instanceof Error ? err.message : String(err) }
    }
  }

  // ─── Internals ──────────────────────────────────────────────────────────────

  private async fetchCalendar(body: TapCalendarRequest): Promise<TapCalendarEntry[]> {
    const url = `${this.baseUrl}/api/calendar?functionName=calendar`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Accept':       'application/json',
          'Content-Type': 'application/json',
          'User-Agent':   'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Referer':      `${this.baseUrl}/en-pt`,
        },
        body:   JSON.stringify(body),
        signal: controller.signal,
      })
      clearTimeout(timer)

      if (res.status === 429) throw new AdapterError('Rate limited by TAP', this.name, 'RATE_LIMITED')
      if (res.status === 403) throw new AdapterError('Blocked by TAP (403)', this.name, 'BLOCKED')
      if (!res.ok)             throw new AdapterError(`TAP HTTP ${res.status}`, this.name, 'NETWORK_ERROR')

      const json = (await res.json()) as TapCalendarResponse
      return json?.data?.bestPriceForDates ?? []
    } catch (err) {
      clearTimeout(timer)
      if (err instanceof AdapterError) throw err
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AdapterError(`TAP request timed out after ${this.timeoutMs}ms`, this.name, 'TIMEOUT', err)
      }
      throw new AdapterError(
        `TAP network error: ${err instanceof Error ? err.message : String(err)}`,
        this.name,
        'NETWORK_ERROR',
        err instanceof Error ? err : undefined,
      )
    }
  }

  private normalise(entry: TapCalendarEntry, oneWay: boolean, adults: number): NormalizedFareResult | null {
    const cabinClass: CabinClass = 'ECONOMY'
    const tripType:   TripType   = oneWay ? 'ONE_WAY' : 'ROUND_TRIP'
    const depAt = new Date(entry.departureDate).toISOString()
    const dateYMD = entry.departureDate.slice(0, 10)

    const resultHash = ResultHashService.compute({
      origin:      entry.departureAirport,
      destination: entry.arrivalAirport,
      airlineCode: TAP_AIRLINE_CODE,
      cabinClass,
      tripType,
      departureAt: depAt,
      adults,
      totalPrice:  entry.bestTotalPrice,
      source:      this.name,
    })

    return {
      id:               randomUUID(),
      routeOrigin:      entry.departureAirport,
      routeDestination: entry.arrivalAirport,
      airlineCode:      TAP_AIRLINE_CODE,
      cabinClass,
      tripType,
      departureAt:      depAt,
      durationMinutes:  undefined,    // calendar endpoint doesn't expose duration
      stops:            0,            // assume direct for now (TAP best-price aggregates all options)
      price:            entry.bestTotalPrice,
      currency:         entry.currency,
      status:           'CANDIDATE',
      alertLevel:       'NORMAL',
      resultHash,
      source:           this.name,
      fetchedAt:        new Date().toISOString(),
      deeplink:         buildDeeplink(entry.departureAirport, entry.arrivalAirport, dateYMD, adults, oneWay),
      segments:         [],
    }
  }
}
