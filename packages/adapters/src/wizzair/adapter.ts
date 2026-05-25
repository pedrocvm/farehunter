/**
 * WizzairFareAdapter
 *
 * Queries Wizz Air's public farechart endpoint to discover real fares.
 *
 * Endpoint used:   POST {baseUrl}/{apiVersion}/Api/asset/farechart
 * Auth required:   none (any X-RequestVerificationToken value is accepted)
 * Coverage:        Wizz routes only — primarily Central/Eastern Europe,
 *                  UK, Iberia, Italy, MENA. Hub: BUD, WAW, KTW, OTP, LTN.
 *
 * Strategy:
 *   The /farechart endpoint returns up to 21 daily fares (departureDate ± dayInterval)
 *   for a given route. We center on the first day of each month and call once or
 *   twice per month to cover the full calendar.
 *
 * Currency handling:
 *   Wizz returns prices in the *origin airport's local currency* (HUF for BUD,
 *   PLN for KTW/WAW, GBP for LTN, RON for OTP, EUR for OPO/MAD/...).
 *   The adapter only accepts EUR fares; non-EUR entries are dropped to avoid
 *   feeding €17 000 BUD→LTN tickets into the pipeline. Conversion can be added
 *   later via the ExchangeRate table.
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
import type { WizzConfig, WizzFarechartResponse, WizzFareEntry } from './types.js'

const DEFAULT_BASE_URL    = 'https://be.wizzair.com'
const DEFAULT_API_VERSION = '28.10.0'
const DEFAULT_TIMEOUT_MS  = 12_000
const DEFAULT_DELAY_MS    = 350
const DEFAULT_INTERVAL    = 7        // ± days per request (max 10 enforced by API)

const WIZZ_AIRLINE_CODE: string = 'W6'   // IATA code for Wizz Air

/**
 * Wizz only operates within Europe + Middle East + Africa fringe.
 * The network is anchored at these hubs; every Wizz route touches at least one.
 * This list lets us reject impossible routes (e.g. LIS→GRU) without burning
 * an API call — calling Wizz on every scanner route triggers a 503 ban fast.
 */
const WIZZ_HUBS = new Set([
  'BUD','KTW','WAW','KRK','GDN','WMI',                  // Hungary + Poland
  'OTP','CLJ','IAS','TSR','SBZ',                         // Romania
  'SOF','VAR',                                           // Bulgaria
  'BEG','TIA','SKP','PRG',                               // Balkans + Czech
  'BRU','CRL','MLA',                                     // Western
  'ABU','JED','MED','RUH','DXB','AUH','AMM','TLV',       // Middle East
  'KEF','LTN',                                           // Other UK/IS
])

/** Wizz fare destinations / origins outside hubs — these are seasonal but real. */
const WIZZ_LEISURE = new Set([
  // Iberia
  'OPO','LIS','MAD','BCN','FAO','AGP','ALC','SVQ','VLC','MAH','IBZ','PMI','TFS','LPA',
  // UK
  'LON','LGW','STN','LPL','BRS','LBA','EMA','BHX','EDI','GLA','CWL','ABZ','NCL',
  // France
  'CDG','BVA','ORY','MRS','NCE','LYS','TLS','BOD','NTE',
  // Italy
  'FCO','CIA','MXP','BGY','VCE','VRN','NAP','TRN','BLQ','PSA','CAG','OLB','BRI',
  // DE / AT / CH
  'FRA','HHN','MUC','BER','HAM','CGN','STR','NUE','DUS','VIE','SZG','ZRH','GVA',
  // Benelux / Nordic
  'AMS','EIN','RTM','CPH','OSL','TRF','SVG','BGO','STO','ARN','HEL',
  // Greece + islands
  'ATH','SKG','HER','CHQ','RHO','KGS','MJT','CFU','ZTH','SMI','JTR','JMK','PFO','LCA',
  // Turkey + MENA
  'IST','SAW','AYT','ESB','ADB','RAK','CMN','TUN','HRG','RMF','CAI',
  // Caucasus
  'TBS','EVN','GYD','KUT',
])

function wizzSupports(origin: string, destination: string): boolean {
  const A = origin.toUpperCase(), B = destination.toUpperCase()
  const inA = WIZZ_HUBS.has(A) || WIZZ_LEISURE.has(A)
  const inB = WIZZ_HUBS.has(B) || WIZZ_LEISURE.has(B)
  if (!inA || !inB) return false
  // Must touch at least one hub — Wizz doesn't fly leisure-to-leisure
  return WIZZ_HUBS.has(A) || WIZZ_HUBS.has(B)
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

function toYMD(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function monthFirstDay(year: number, monthZeroIdx: number): Date {
  return new Date(Date.UTC(year, monthZeroIdx, 1))
}

/**
 * Deep-link to the Wizz booking flow for a specific date + route.
 */
function buildDeeplink(origin: string, destination: string, dateYMD: string, adults: number): string {
  return `https://wizzair.com/en-gb/booking/select-flight/${origin}/${destination}/${dateYMD}/null/${adults}/0/0/null`
}

export class WizzairFareAdapter implements AirlineAdapter {
  readonly name = 'wizzair'

  private readonly baseUrl:        string
  private readonly apiVersion:     string
  private readonly timeoutMs:      number
  private readonly requestDelayMs: number
  private readonly dayInterval:    number

  // Circuit breaker — when Wizz starts returning 503s we mute the adapter
  // for the rest of the process lifetime (or until N minutes elapse).
  private consecutive503s = 0
  private mutedUntil       = 0
  private readonly muteThreshold = 5
  private readonly muteDurationMs = 10 * 60 * 1000  // 10 min

  constructor(config: WizzConfig = {}) {
    this.baseUrl        = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '')
    this.apiVersion     = config.apiVersion ?? DEFAULT_API_VERSION
    this.timeoutMs      = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.requestDelayMs = config.requestDelayMs ?? DEFAULT_DELAY_MS
    this.dayInterval    = Math.min(10, Math.max(1, config.dayInterval ?? DEFAULT_INTERVAL))
  }

  private isMuted(): boolean {
    if (Date.now() < this.mutedUntil) return true
    if (Date.now() >= this.mutedUntil && this.mutedUntil !== 0) {
      // Mute window expired — reset the circuit
      this.consecutive503s = 0
      this.mutedUntil = 0
    }
    return false
  }

  private record503(): void {
    this.consecutive503s++
    if (this.consecutive503s >= this.muteThreshold) {
      this.mutedUntil = Date.now() + this.muteDurationMs
      logger.warn({ adapter: this.name, muteForMs: this.muteDurationMs }, 'wizzair: circuit-breaker tripped (5+ consecutive 503s) — muting')
    }
  }

  private recordOk(): void {
    this.consecutive503s = 0
  }

  async search(input: FlightSearchInput): Promise<NormalizedFareResult[]> {
    if (input.cabinClass !== 'ECONOMY') return []   // Wizz is single-class

    // Reject routes Wizz cannot fly — saves bandwidth and avoids the 503 ban
    // that fires after a handful of off-network requests.
    if (!wizzSupports(input.origin, input.destination)) return []

    // Circuit breaker — if Wizz has been throwing 503s, back off entirely.
    if (this.isMuted()) return []

    const adults = input.passengers.adults
    const base   = new Date(input.departureDate + 'T00:00:00Z')

    // Centre points: 1st and ~mid month to cover the whole month (±dayInterval each)
    const centres: Date[] = [
      monthFirstDay(base.getUTCFullYear(), base.getUTCMonth()),
      monthFirstDay(base.getUTCFullYear(), base.getUTCMonth() + 1),
    ]
    // Add an inner-month centre to fill gaps
    const innerCentre = new Date(centres[0]!)
    innerCentre.setUTCDate(15)
    centres.splice(1, 0, innerCentre)

    const seen = new Set<string>()
    const results: NormalizedFareResult[] = []

    for (let i = 0; i < centres.length; i++) {
      const centre = centres[i]!
      const entries = await this.fetchFarechart(input.origin, input.destination, toYMD(centre)).catch((err) => {
        logger.warn({ err: err instanceof Error ? err.message : String(err), adapter: this.name, route: `${input.origin}-${input.destination}`, centre: toYMD(centre) }, 'wizzair: fetch failed')
        return [] as WizzFareEntry[]
      })

      for (const e of entries) {
        if (e.priceType !== 'price') continue
        if (!e.price || e.price.amount <= 0) continue
        if (e.price.currencyCode !== 'EUR') continue   // ignore HUF/PLN/GBP for now
        const dateKey = e.date.slice(0, 10)
        if (seen.has(dateKey)) continue
        seen.add(dateKey)

        const norm = this.normalise(e, input.origin, input.destination, adults)
        if (norm) results.push(norm)
      }

      if (i < centres.length - 1) await delay(this.requestDelayMs)
    }

    // If returnDate is set, scan return leg as separate one-way fares
    if (input.returnDate) {
      const retBase = new Date(input.returnDate + 'T00:00:00Z')
      const retCentres = [
        monthFirstDay(retBase.getUTCFullYear(), retBase.getUTCMonth()),
        new Date(Date.UTC(retBase.getUTCFullYear(), retBase.getUTCMonth(), 15)),
      ]
      await delay(this.requestDelayMs)
      for (const centre of retCentres) {
        const entries = await this.fetchFarechart(input.destination, input.origin, toYMD(centre)).catch(() => [])
        for (const e of entries) {
          if (e.priceType !== 'price' || !e.price || e.price.amount <= 0) continue
          if (e.price.currencyCode !== 'EUR') continue
          const dateKey = `R:${e.date.slice(0, 10)}`
          if (seen.has(dateKey)) continue
          seen.add(dateKey)
          const norm = this.normalise(e, input.destination, input.origin, adults)
          if (norm) results.push(norm)
        }
        await delay(this.requestDelayMs)
      }
    }

    logger.debug({ adapter: this.name, route: `${input.origin}-${input.destination}`, count: results.length }, 'WizzairFareAdapter.search complete')
    return results.sort((a, b) => a.price - b.price)
  }

  async healthCheck(): Promise<AdapterHealthResult> {
    const start = Date.now()
    try {
      // Probe a known route: LTN→BUD (Wizz hub, always available)
      const entries = await this.fetchFarechart('LTN', 'BUD', toYMD(new Date(Date.now() + 30 * 86_400_000)))
      const ok = entries.length > 0
      return { isHealthy: ok, responseMs: Date.now() - start }
    } catch (err) {
      return { isHealthy: false, responseMs: Date.now() - start, error: err instanceof Error ? err.message : String(err) }
    }
  }

  // ─── Internals ──────────────────────────────────────────────────────────────

  private async fetchFarechart(
    origin:      string,
    destination: string,
    centreYMD:   string,
  ): Promise<WizzFareEntry[]> {
    const url = `${this.baseUrl}/${this.apiVersion}/Api/asset/farechart`
    const body = {
      isRescueFare:   false,
      adultCount:     1,
      childCount:     0,
      dayInterval:    this.dayInterval,
      wdc:            false,
      isFlightChange: false,
      flightList: [
        { departureStation: origin, arrivalStation: destination, date: `${centreYMD}T00:00:00` },
      ],
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Accept':                       'application/json',
          'Content-Type':                 'application/json',
          'Origin':                       'https://wizzair.com',
          'Referer':                      `https://wizzair.com/en-gb/booking/select-flight/${origin}/${destination}/${centreYMD}/null/1/0/0/null`,
          'User-Agent':                   'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'X-RequestVerificationToken':   '0000000000000000000000000000aaaa',
        },
        body:    JSON.stringify(body),
        signal:  controller.signal,
      })
      clearTimeout(timer)

      if (res.status === 429 || res.status === 503) {
        this.record503()
        throw new AdapterError(`Wizz Air HTTP ${res.status} (rate limit / soft ban)`, this.name, 'RATE_LIMITED')
      }
      if (res.status === 400) {
        // 400 with validationCodes is normal for "no Wizz route" — return empty
        this.recordOk()  // 400 is a *valid* response, no ban risk
        await res.text().catch(() => null)
        return []
      }
      if (!res.ok) throw new AdapterError(`Wizz Air HTTP ${res.status}`, this.name, 'NETWORK_ERROR')

      const json = (await res.json()) as WizzFarechartResponse
      this.recordOk()
      return json.outboundFlights ?? []
    } catch (err) {
      clearTimeout(timer)
      if (err instanceof AdapterError) throw err
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AdapterError(`Wizz Air request timed out after ${this.timeoutMs}ms`, this.name, 'TIMEOUT', err)
      }
      throw new AdapterError(
        `Wizz Air network error: ${err instanceof Error ? err.message : String(err)}`,
        this.name,
        'NETWORK_ERROR',
        err instanceof Error ? err : undefined,
      )
    }
  }

  private normalise(
    entry:       WizzFareEntry,
    origin:      string,
    destination: string,
    adults:      number,
  ): NormalizedFareResult | null {
    const cabinClass: CabinClass = 'ECONOMY'
    const tripType:   TripType   = 'ONE_WAY'
    const depAt = new Date(entry.date).toISOString()
    const dateYMD = entry.date.slice(0, 10)

    const resultHash = ResultHashService.compute({
      origin,
      destination,
      airlineCode: WIZZ_AIRLINE_CODE,
      cabinClass,
      tripType,
      departureAt: depAt,
      adults,
      totalPrice:  entry.price.amount,
      source:      this.name,
    })

    return {
      id:               randomUUID(),
      routeOrigin:      origin,
      routeDestination: destination,
      airlineCode:      WIZZ_AIRLINE_CODE,
      cabinClass,
      tripType,
      departureAt:      depAt,
      durationMinutes:  undefined,
      stops:            0,           // Wizz operates point-to-point only
      price:            entry.price.amount,
      currency:         entry.price.currencyCode,
      status:           'CANDIDATE',
      alertLevel:       'NORMAL',
      resultHash,
      source:           this.name,
      fetchedAt:        new Date().toISOString(),
      deeplink:         buildDeeplink(origin, destination, dateYMD, adults),
      segments:         [],
    }
  }
}
