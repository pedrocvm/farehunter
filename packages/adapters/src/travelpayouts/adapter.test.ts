import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { TravelpayoutsFareAdapter } from './adapter.js'
import type { FlightSearchInput } from '@farehunter/core'

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const CONFIG = {
  token: 'test-token-123',
  marker: '999999',
  baseUrl: 'https://api.travelpayouts.com',
  currency: 'usd',
}

const SEARCH_INPUT: FlightSearchInput = {
  origin: 'GRU',
  destination: 'LIS',
  departureDate: '2026-07-15',
  cabinClass: 'ECONOMY',
  passengers: { adults: 1, children: 0, infants: 0 },
}

function makeTicket(overrides: Record<string, unknown> = {}) {
  return {
    price: 450,
    airline: 'TP',
    flight_number: 100,
    departure_at: '2026-07-15T10:00:00Z',
    return_at: null,
    expires_at: '2026-07-14T10:00:00Z',
    number_of_changes: 0,
    found_at: '2026-07-01T00:00:00Z',
    duration: 620,
    duration_to: 620,
    duration_back: null,
    link: '/flights/gru-lis/2026-07-15/?marker=999999',
    destination: 'LIS',
    destination_iata: 'LIS',
    origin: 'GRU',
    origin_iata: 'GRU',
    ...overrides,
  }
}

function makeResponse(tickets: Record<string, unknown>[] = [makeTicket()]) {
  // Actual TP format: data[destinationCode][transfersCount] = ticket
  const data: Record<string, unknown> = {}
  for (const t of tickets) {
    const dest = (t['destination_iata'] ?? t['destination']) as string
    if (!data[dest]) data[dest] = {}
    const destGroup = data[dest] as Record<string, unknown>
    destGroup[String(t['number_of_changes'] ?? 0)] = t
  }
  return { success: true, data, currency: 'usd' }
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('TravelpayoutsFareAdapter', () => {
  const adapter = new TravelpayoutsFareAdapter(CONFIG)

  beforeEach(() => {
    vi.resetAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  // ─── Constructor & fromEnv ──────────────────────────────────────────────

  describe('fromEnv', () => {
    it('creates adapter from env vars', () => {
      process.env['TRAVELPAYOUTS_TOKEN'] = 'env-token'
      process.env['TRAVELPAYOUTS_MARKER'] = '123456'
      const a = TravelpayoutsFareAdapter.fromEnv()
      expect(a.name).toBe('travelpayouts')
      delete process.env['TRAVELPAYOUTS_TOKEN']
      delete process.env['TRAVELPAYOUTS_MARKER']
    })

    it('throws when token is missing', () => {
      delete process.env['TRAVELPAYOUTS_TOKEN']
      delete process.env['TRAVELPAYOUTS_MARKER']
      expect(() => TravelpayoutsFareAdapter.fromEnv()).toThrow(/TRAVELPAYOUTS_TOKEN/)
    })
  })

  // ─── search ────────────────────────────────────────────────────────────

  describe('search', () => {
    it('returns empty array for non-ECONOMY cabin classes', async () => {
      const fetchSpy = vi.spyOn(global, 'fetch')
      const results = await adapter.search({ ...SEARCH_INPUT, cabinClass: 'BUSINESS' })
      expect(results).toEqual([])
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('maps a single ticket to a NormalizedFareResult', async () => {
      vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(JSON.stringify(makeResponse()), { status: 200 }),
      )

      const results = await adapter.search(SEARCH_INPUT)

      expect(results).toHaveLength(1)
      const [fare] = results
      expect(fare).toBeDefined()
      expect(fare!.routeOrigin).toBe('GRU')
      expect(fare!.routeDestination).toBe('LIS')
      expect(fare!.airlineCode).toBe('TP')
      expect(fare!.price).toBe(450)
      expect(fare!.currency).toBe('USD')
      expect(fare!.cabinClass).toBe('ECONOMY')
      expect(fare!.tripType).toBe('ONE_WAY')
      expect(fare!.stops).toBe(0)
      expect(fare!.status).toBe('UNVERIFIED')
      expect(fare!.source).toBe('travelpayouts')
      expect(fare!.resultHash).toHaveLength(32)
      expect(fare!.deeplink).toContain('aviasales.com')
      expect(fare!.segments).toHaveLength(1)
    })

    it('maps a round-trip ticket correctly', async () => {
      const ticket = makeTicket({
        return_at: '2026-07-29T14:00:00Z',
        duration_back: 590,
      })
      vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(JSON.stringify(makeResponse([ticket])), { status: 200 }),
      )

      const [fare] = await adapter.search({ ...SEARCH_INPUT, returnDate: '2026-07-29' })

      expect(fare!.tripType).toBe('ROUND_TRIP')
      expect(fare!.returnAt).toBe('2026-07-29T14:00:00.000Z')
      expect(fare!.segments).toHaveLength(2)
    })

    it('maps multiple tickets sorted by price', async () => {
      // Use different destinations or different transfer counts to avoid key collision
      // (format is data[dest][transfers] so same dest+transfers overwrites)
      const response = makeResponse([
        makeTicket({ price: 800, airline: 'LA', destination_iata: 'MAD', destination: 'MAD' }),
        makeTicket({ price: 450, airline: 'TP', destination_iata: 'LIS', destination: 'LIS' }),
        makeTicket({ price: 620, airline: 'AD', destination_iata: 'LIS', destination: 'LIS', number_of_changes: 1 }),
      ])

      vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(JSON.stringify(response), { status: 200 }),
      )

      const results = await adapter.search(SEARCH_INPUT)
      expect(results).toHaveLength(3)
      expect(results[0]!.price).toBe(450)
      expect(results[1]!.price).toBe(620)
      expect(results[2]!.price).toBe(800)
    })

    it('returns empty array when API returns no data', async () => {
      vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(JSON.stringify({ success: true, data: {}, currency: 'usd' }), { status: 200 }),
      )

      const results = await adapter.search(SEARCH_INPUT)
      expect(results).toEqual([])
    })

    it('skips tickets with invalid price', async () => {
      const ticket = makeTicket({ price: 0 })
      vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(JSON.stringify(makeResponse([ticket])), { status: 200 }),
      )

      const results = await adapter.search(SEARCH_INPUT)
      expect(results).toEqual([])
    })

    it('sends X-Access-Token header (never in query string)', async () => {
      const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(JSON.stringify(makeResponse()), { status: 200 }),
      )

      await adapter.search(SEARCH_INPUT)

      const [url, init] = fetchSpy.mock.calls[0]!
      expect(String(url)).not.toContain('token=')
      expect((init?.headers as Record<string, string>)['X-Access-Token']).toBe('test-token-123')
    })

    it('includes depart_date in request URL', async () => {
      const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(JSON.stringify(makeResponse()), { status: 200 }),
      )

      await adapter.search(SEARCH_INPUT)

      const [url] = fetchSpy.mock.calls[0]!
      expect(String(url)).toContain('depart_date=2026-07-15')
    })

    it('includes return_date when provided', async () => {
      const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(JSON.stringify(makeResponse()), { status: 200 }),
      )

      await adapter.search({ ...SEARCH_INPUT, returnDate: '2026-07-29' })

      const [url] = fetchSpy.mock.calls[0]!
      expect(String(url)).toContain('return_date=2026-07-29')
    })
  })

  // ─── Error handling ────────────────────────────────────────────────────

  describe('error handling', () => {
    it('throws AdapterError RATE_LIMITED on 429', async () => {
      vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(null, { status: 429 }),
      )

      await expect(adapter.search(SEARCH_INPUT)).rejects.toMatchObject({
        name: 'AdapterError',
        code: 'RATE_LIMITED',
      })
    })

    it('throws AdapterError BLOCKED on 401', async () => {
      vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(null, { status: 401 }),
      )

      await expect(adapter.search(SEARCH_INPUT)).rejects.toMatchObject({
        code: 'BLOCKED',
      })
    })

    it('throws AdapterError BLOCKED on 403', async () => {
      vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(null, { status: 403 }),
      )

      await expect(adapter.search(SEARCH_INPUT)).rejects.toMatchObject({
        code: 'BLOCKED',
      })
    })

    it('throws AdapterError NETWORK_ERROR on non-ok status', async () => {
      vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(null, { status: 503 }),
      )

      await expect(adapter.search(SEARCH_INPUT)).rejects.toMatchObject({
        code: 'NETWORK_ERROR',
      })
    })

    it('throws AdapterError TIMEOUT when fetch aborts', async () => {
      vi.spyOn(global, 'fetch').mockImplementation(() => {
        const err = new Error('The operation was aborted')
        err.name = 'AbortError'
        return Promise.reject(err)
      })

      await expect(adapter.search(SEARCH_INPUT)).rejects.toMatchObject({
        code: 'TIMEOUT',
      })
    })

    it('throws AdapterError NETWORK_ERROR on fetch rejection', async () => {
      vi.spyOn(global, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'))

      await expect(adapter.search(SEARCH_INPUT)).rejects.toMatchObject({
        code: 'NETWORK_ERROR',
      })
    })

    it('throws AdapterError UNKNOWN when API returns success: false', async () => {
      vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(JSON.stringify({ success: false, error: 'No data', data: {} }), { status: 200 }),
      )

      await expect(adapter.search(SEARCH_INPUT)).rejects.toMatchObject({
        code: 'UNKNOWN',
      })
    })

    it('isRetryable returns true for RATE_LIMITED', async () => {
      vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(null, { status: 429 }),
      )

      try {
        await adapter.search(SEARCH_INPUT)
      } catch (err: unknown) {
        expect((err as { isRetryable?: () => boolean }).isRetryable?.()).toBe(true)
      }
    })
  })

  // ─── healthCheck ────────────────────────────────────────────────────────

  describe('healthCheck', () => {
    it('returns isHealthy: true on successful response', async () => {
      vi.spyOn(global, 'fetch').mockResolvedValue(
        new Response(JSON.stringify({ success: true, data: {}, currency: 'usd' }), { status: 200 }),
      )

      const result = await adapter.healthCheck()
      expect(result.isHealthy).toBe(true)
      expect(typeof result.responseMs).toBe('number')
    })

    it('returns isHealthy: false on network error', async () => {
      vi.spyOn(global, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'))

      const result = await adapter.healthCheck()
      expect(result.isHealthy).toBe(false)
      expect(result.error).toBeTruthy()
    })
  })
})
