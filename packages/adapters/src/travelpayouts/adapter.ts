import { logger } from '@farehunter/core'
import type {
  AirlineAdapter,
  AdapterHealthResult,
  FlightSearchInput,
  NormalizedFareResult,
} from '@farehunter/core'
import { AdapterError } from '../errors.js'
import { mapCheapTicket } from './mapper.js'
import type { TpCheapResponse, TpCheapTicket, TravelpayoutsConfig } from './types.js'

const DEFAULT_BASE_URL = 'https://api.travelpayouts.com'
const DEFAULT_CURRENCY = 'usd'
const DEFAULT_TIMEOUT_MS = 10_000

/**
 * TravelpayoutsFareAdapter
 *
 * Searches for cheap fares via the Travelpayouts REST API.
 *
 * Endpoint used: GET /v1/prices/cheap
 * - Only supports ECONOMY class (the endpoint does not expose cabin selection)
 * - Returns UNVERIFIED results (Travelpayouts is a meta-search engine;
 *   prices must be confirmed before purchase)
 * - Server-side only — `token` and `marker` must never reach the browser
 *
 * Usage:
 *   const adapter = TravelpayoutsFareAdapter.fromEnv()
 *   const fares = await adapter.search(input)
 */
export class TravelpayoutsFareAdapter implements AirlineAdapter {
  readonly name = 'travelpayouts'

  private readonly token: string
  private readonly marker: string
  private readonly baseUrl: string
  private readonly currency: string
  private readonly timeoutMs: number

  constructor(config: TravelpayoutsConfig) {
    this.token = config.token
    this.marker = config.marker
    this.baseUrl = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '')
    this.currency = config.currency ?? DEFAULT_CURRENCY
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  /**
   * Convenience factory — reads credentials from environment variables.
   * Must only be called in server-side / Node.js contexts.
   *
   * Required env vars:
   *   TRAVELPAYOUTS_TOKEN  — API access token
   *   TRAVELPAYOUTS_MARKER — partner marker
   *
   * Optional:
   *   TRAVELPAYOUTS_BASE_URL  — override API base (default https://api.travelpayouts.com)
   *   TRAVELPAYOUTS_CURRENCY  — currency code (default usd)
   */
  static fromEnv(): TravelpayoutsFareAdapter {
    const token = process.env['TRAVELPAYOUTS_TOKEN']
    const marker = process.env['TRAVELPAYOUTS_MARKER']

    if (!token || !marker) {
      throw new Error(
        'TravelpayoutsFareAdapter.fromEnv: TRAVELPAYOUTS_TOKEN and TRAVELPAYOUTS_MARKER env vars are required',
      )
    }

    const config: TravelpayoutsConfig = { token, marker }
    const baseUrl = process.env['TRAVELPAYOUTS_BASE_URL']
    const currency = process.env['TRAVELPAYOUTS_CURRENCY']
    if (baseUrl) config.baseUrl = baseUrl
    if (currency) config.currency = currency
    return new TravelpayoutsFareAdapter(config)
  }

  /**
   * Search for cheap fares on a given route.
   *
   * Note: /v1/prices/cheap only returns ECONOMY class results.
   * If the caller requests a different cabin class, an empty array is returned
   * immediately without calling the API.
   */
  async search(input: FlightSearchInput): Promise<NormalizedFareResult[]> {
    if (input.cabinClass !== 'ECONOMY') {
      logger.debug(
        { adapter: this.name, cabinClass: input.cabinClass },
        'TravelpayoutsFareAdapter: non-ECONOMY cabin not supported — returning empty',
      )
      return []
    }

    const params = this.buildParams(input)
    const url = `${this.baseUrl}/v1/prices/cheap?${params.toString()}`

    logger.debug({ adapter: this.name, url }, 'TravelpayoutsFareAdapter.search')

    const raw = await this.fetchWithTimeout(url)
    return this.parseAndMap(raw, input.origin, input.passengers.adults)
  }

  async healthCheck(): Promise<AdapterHealthResult> {
    const start = Date.now()

    // Probe with a well-known cheap route — no real search, just validates auth + connectivity
    const params = new URLSearchParams({
      origin: 'GRU',
      destination: 'MIA',
      currency: this.currency,
      limit: '1',
    })
    const url = `${this.baseUrl}/v1/prices/cheap?${params.toString()}`

    try {
      const res = await this.fetchWithTimeout(url)
      const ok = res.success !== false
      return { isHealthy: ok, responseMs: Date.now() - start }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      return { isHealthy: false, responseMs: Date.now() - start, error: message }
    }
  }

  // ─── Private helpers ──────────────────────────────────────────────────────

  private buildParams(input: FlightSearchInput): URLSearchParams {
    const params = new URLSearchParams({
      origin: input.origin,
      destination: input.destination,
      currency: this.currency,
    })

    // Use month granularity (YYYY-MM) — returns all cached fares for the month
    // rather than a specific day, which dramatically increases hit rate.
    params.set('depart_date', input.departureDate.slice(0, 7))

    if (input.returnDate) {
      params.set('return_date', input.returnDate.slice(0, 7))
    }

    return params
  }

  private async fetchWithTimeout(url: string): Promise<TpCheapResponse> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)

    try {
      const res = await fetch(url, {
        headers: {
          'X-Access-Token': this.token,
          'Accept': 'application/json',
        },
        signal: controller.signal,
      })

      clearTimeout(timer)

      if (res.status === 429) {
        throw new AdapterError('Rate limited by Travelpayouts', this.name, 'RATE_LIMITED')
      }

      if (res.status === 401 || res.status === 403) {
        throw new AdapterError(
          `Travelpayouts auth error: ${res.status}`,
          this.name,
          'BLOCKED',
        )
      }

      if (!res.ok) {
        throw new AdapterError(
          `Travelpayouts HTTP ${res.status}`,
          this.name,
          'NETWORK_ERROR',
        )
      }

      const json = await res.json() as TpCheapResponse

      if (json.success === false) {
        throw new AdapterError(
          `Travelpayouts API error: ${json.error ?? 'unknown'}`,
          this.name,
          'UNKNOWN',
        )
      }

      return json
    } catch (err) {
      clearTimeout(timer)

      if (err instanceof AdapterError) throw err

      if (err instanceof Error && err.name === 'AbortError') {
        throw new AdapterError(
          `Travelpayouts request timed out after ${this.timeoutMs}ms`,
          this.name,
          'TIMEOUT',
          err,
        )
      }

      throw new AdapterError(
        `Travelpayouts network error: ${err instanceof Error ? err.message : String(err)}`,
        this.name,
        'NETWORK_ERROR',
        err instanceof Error ? err : undefined,
      )
    }
  }

  /**
   * Parse the /v1/prices/cheap response and map all entries to NormalizedFareResult.
   *
   * Actual response shape (confirmed against live API):
   *   data[destinationCode][transfersCount] = TpCheapTicket
   *
   * e.g. { "LIS": { "0": { ticket }, "1": { ticket } } }
   */
  private parseAndMap(response: TpCheapResponse, origin: string, adults: number): NormalizedFareResult[] {
    const currency = response.currency ?? this.currency
    const results: NormalizedFareResult[] = []

    if (!response.data || typeof response.data !== 'object') {
      return []
    }

    for (const [destinationCode, destGroup] of Object.entries(response.data)) {
      if (!destGroup || typeof destGroup !== 'object') continue

      // Each value is a TpCheapTicket keyed by number of transfers ("0", "1", …)
      for (const ticket of Object.values(destGroup)) {
        if (!ticket || typeof ticket.price !== 'number' || ticket.price <= 0) continue

        try {
          const fare = mapCheapTicket(ticket, origin, destinationCode, currency, adults, this.name)
          results.push(fare)
        } catch (err) {
          logger.warn(
            { adapter: this.name, err, ticket },
            'TravelpayoutsFareAdapter: skipping unmappable ticket',
          )
        }
      }
    }

    return results.sort((a, b) => a.price - b.price)
  }
}
