/**
 * KiwiFareAdapter
 *
 * Live multi-source flight search via Kiwi.com's Tequila API.
 * Used as a fallback for routes that no direct-airline scraper covers
 * (e.g. PT↔Brazil, long-haul, multi-leg).
 *
 * IMPORTANT — this is NOT a static-cache aggregator like Travelpayouts.
 * Tequila performs real-time multi-airline search at request time and
 * returns actual bookable inventory. It is the "alternativa válida" the
 * user authorised when direct scraping fails.
 *
 * Requires a free API key from https://tequila.kiwi.com/portal/.
 * Stored server-side only via the KIWI_API_KEY env var.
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
import type { KiwiConfig, KiwiSearchResponse, KiwiFlight } from './types.js'

const DEFAULT_BASE_URL  = 'https://api.tequila.kiwi.com'
const DEFAULT_TIMEOUT   = 15_000
const DEFAULT_LIMIT     = 30

function toDDMMYYYY(ymd: string): string {
  // YYYY-MM-DD → DD/MM/YYYY
  const [y, m, d] = ymd.split('-')
  return `${d}/${m}/${y}`
}

export class KiwiFareAdapter implements AirlineAdapter {
  readonly name = 'kiwi'

  private readonly apiKey:     string
  private readonly baseUrl:    string
  private readonly timeoutMs:  number
  private readonly limit:      number

  constructor(config: KiwiConfig) {
    if (!config.apiKey) {
      throw new Error('KiwiFareAdapter: apiKey is required (KIWI_API_KEY env var)')
    }
    this.apiKey    = config.apiKey
    this.baseUrl   = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '')
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT
    this.limit     = config.resultLimit ?? DEFAULT_LIMIT
  }

  static fromEnv(): KiwiFareAdapter | null {
    const apiKey = process.env['KIWI_API_KEY']
    if (!apiKey) return null
    return new KiwiFareAdapter({ apiKey })
  }

  async search(input: FlightSearchInput): Promise<NormalizedFareResult[]> {
    if (input.cabinClass !== 'ECONOMY') return []   // tier of search Tequila exposes for free

    const dateYMD = input.departureDate
    // Search ±15 days around requested date to widen the catch
    const from = new Date(dateYMD + 'T00:00:00Z')
    const to   = new Date(from)
    to.setUTCDate(to.getUTCDate() + 15)
    const fromYMD = from.toISOString().slice(0, 10)
    const toYMD   = to.toISOString().slice(0, 10)

    const params = new URLSearchParams({
      fly_from:        input.origin,
      fly_to:          input.destination,
      date_from:       toDDMMYYYY(fromYMD),
      date_to:         toDDMMYYYY(toYMD),
      adults:          String(input.passengers.adults),
      curr:            'EUR',
      limit:           String(this.limit),
      max_stopovers:   '2',
      sort:            'price',
      asc:             '1',
      vehicle_type:    'aircraft',
    })

    if (input.returnDate) {
      const retFrom = new Date(input.returnDate + 'T00:00:00Z')
      const retTo   = new Date(retFrom)
      retTo.setUTCDate(retTo.getUTCDate() + 15)
      params.set('return_from', toDDMMYYYY(retFrom.toISOString().slice(0, 10)))
      params.set('return_to',   toDDMMYYYY(retTo.toISOString().slice(0, 10)))
    }

    const url = `${this.baseUrl}/v2/search?${params.toString()}`

    let json: KiwiSearchResponse
    try {
      json = await this.fetchWithTimeout(url)
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : String(err), adapter: this.name, route: `${input.origin}-${input.destination}` }, 'kiwi: search failed')
      return []
    }

    const tripType: TripType = input.returnDate ? 'ROUND_TRIP' : 'ONE_WAY'
    const cabinClass: CabinClass = 'ECONOMY'

    return (json.data ?? []).map((f) => this.normalise(f, tripType, cabinClass, input.passengers.adults))
                              .filter((x): x is NormalizedFareResult => x !== null)
                              .sort((a, b) => a.price - b.price)
  }

  async healthCheck(): Promise<AdapterHealthResult> {
    const start = Date.now()
    try {
      // OPO→LIS, near-future, single result — cheap probe
      const fromYMD = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
      const toYMD   = new Date(Date.now() + 33 * 86_400_000).toISOString().slice(0, 10)
      const url = `${this.baseUrl}/v2/search?fly_from=OPO&fly_to=LIS&date_from=${toDDMMYYYY(fromYMD)}&date_to=${toDDMMYYYY(toYMD)}&adults=1&curr=EUR&limit=1`
      await this.fetchWithTimeout(url)
      return { isHealthy: true, responseMs: Date.now() - start }
    } catch (err) {
      return { isHealthy: false, responseMs: Date.now() - start, error: err instanceof Error ? err.message : String(err) }
    }
  }

  // ─── Internals ──────────────────────────────────────────────────────────────

  private async fetchWithTimeout(url: string): Promise<KiwiSearchResponse> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const res = await fetch(url, {
        headers: {
          'apikey': this.apiKey,
          'Accept': 'application/json',
        },
        signal: controller.signal,
      })
      clearTimeout(timer)

      if (res.status === 401 || res.status === 403) {
        throw new AdapterError(`Kiwi auth error (HTTP ${res.status}) — check KIWI_API_KEY`, this.name, 'BLOCKED')
      }
      if (res.status === 429) {
        throw new AdapterError('Rate limited by Kiwi Tequila', this.name, 'RATE_LIMITED')
      }
      if (!res.ok) {
        throw new AdapterError(`Kiwi HTTP ${res.status}`, this.name, 'NETWORK_ERROR')
      }
      return (await res.json()) as KiwiSearchResponse
    } catch (err) {
      clearTimeout(timer)
      if (err instanceof AdapterError) throw err
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AdapterError(`Kiwi request timed out after ${this.timeoutMs}ms`, this.name, 'TIMEOUT', err)
      }
      throw new AdapterError(
        `Kiwi network error: ${err instanceof Error ? err.message : String(err)}`,
        this.name,
        'NETWORK_ERROR',
        err instanceof Error ? err : undefined,
      )
    }
  }

  private normalise(
    f:           KiwiFlight,
    tripType:    TripType,
    cabinClass:  CabinClass,
    adults:      number,
  ): NormalizedFareResult | null {
    if (!f.price || f.price <= 0) return null

    // For multi-leg flights, use the marketing airline of the first segment.
    // `airlines[0]` is the carrier of the first segment in most cases.
    const airlineCode = (f.airlines && f.airlines[0]) ?? 'XX'
    const stops = Math.max(0, (f.route?.filter((r) => r.return === 0).length ?? 1) - 1)

    const depAt = new Date(f.utc_departure).toISOString()
    const retAt = tripType === 'ROUND_TRIP'
      ? f.route?.find((r) => r.return === 1)?.utc_departure
      : undefined

    const resultHash = ResultHashService.compute({
      origin:      f.cityCodeFrom || f.flyFrom,
      destination: f.cityCodeTo   || f.flyTo,
      airlineCode,
      cabinClass,
      tripType,
      departureAt: depAt,
      ...(retAt && { returnAt: new Date(retAt).toISOString() }),
      adults,
      totalPrice:  f.price,
      source:      this.name,
    })

    return {
      id:               randomUUID(),
      routeOrigin:      f.flyFrom,
      routeDestination: f.flyTo,
      airlineCode,
      cabinClass,
      tripType,
      departureAt:      depAt,
      ...(retAt && { returnAt: new Date(retAt).toISOString() }),
      durationMinutes:  f.duration?.total ? Math.round(f.duration.total / 60) : undefined,
      stops,
      price:            f.price,
      currency:         'EUR',
      status:           'CANDIDATE',
      alertLevel:       'NORMAL',
      resultHash,
      source:           this.name,
      fetchedAt:        new Date().toISOString(),
      deeplink:         f.deep_link,
      segments:         [],
    }
  }
}
