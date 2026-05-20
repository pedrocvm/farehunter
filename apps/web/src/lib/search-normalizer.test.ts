import { describe, it, expect } from 'vitest'
import { normalizeSearch, serializeNormalized } from './search-normalizer'
import type { ExactSearchParams, FlexibleSearchParams, AnywhereSearchParams } from './search-schema'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function d(iso: string): Date {
  const dt = new Date(iso)
  dt.setUTCHours(0, 0, 0, 0)
  return dt
}

function addDays(date: Date, n: number): Date {
  const r = new Date(date)
  r.setUTCDate(r.getUTCDate() + n)
  return r
}

// ─── Exact mode ───────────────────────────────────────────────────────────────

describe('normalizeSearch — exact mode', () => {
  const base: ExactSearchParams = {
    mode: 'exact',
    origin: 'GRU',
    destination: 'LIS',
    departureDate: '2026-08-10',
    oneWay: false,
    returnDate: '2026-08-24',
    cabinClass: 'Economy',
    passengers: 1,
  }

  it('sets departureDateMin === departureDateMax to start of day UTC', () => {
    const n = normalizeSearch(base)
    expect(n.departureDateMin).toEqual(d('2026-08-10'))
    expect(n.departureDateMax).toEqual(d('2026-08-10'))
  })

  it('sets returnDateMin === returnDateMax when returnDate is provided', () => {
    const n = normalizeSearch(base)
    expect(n.returnDateMin).toEqual(d('2026-08-24'))
    expect(n.returnDateMax).toEqual(d('2026-08-24'))
  })

  it('maps cabinClass to DB enum string', () => {
    expect(normalizeSearch(base).cabinClass).toBe('ECONOMY')
    expect(normalizeSearch({ ...base, cabinClass: 'Business' }).cabinClass).toBe('BUSINESS')
    expect(normalizeSearch({ ...base, cabinClass: 'Premium Economy' }).cabinClass).toBe('PREMIUM_ECONOMY')
    expect(normalizeSearch({ ...base, cabinClass: 'First' }).cabinClass).toBe('FIRST')
  })

  it('sets tripType ROUND_TRIP when oneWay is false', () => {
    expect(normalizeSearch(base).tripType).toBe('ROUND_TRIP')
  })

  it('sets tripType ONE_WAY and clears return window when oneWay is true', () => {
    const n = normalizeSearch({ ...base, oneWay: true, returnDate: '2026-08-24' })
    expect(n.tripType).toBe('ONE_WAY')
    expect(n.returnDateMin).toBeUndefined()
    expect(n.returnDateMax).toBeUndefined()
  })

  it('has no return window when returnDate is absent and not one-way', () => {
    const n = normalizeSearch({ ...base, returnDate: undefined })
    expect(n.returnDateMin).toBeUndefined()
    expect(n.returnDateMax).toBeUndefined()
    expect(n.tripType).toBe('ROUND_TRIP')
  })

  it('passes passengers as adults', () => {
    expect(normalizeSearch({ ...base, passengers: 3 }).adults).toBe(3)
  })

  it('preserves origin and destination', () => {
    const n = normalizeSearch(base)
    expect(n.origin).toBe('GRU')
    expect(n.destination).toBe('LIS')
  })
})

// ─── Flexible mode ────────────────────────────────────────────────────────────

describe('normalizeSearch — flexible mode', () => {
  const base: FlexibleSearchParams = {
    mode: 'flexible',
    origin: 'GRU',
    destination: 'BCN',
    dateRangeStart: '2026-09-01',
    dateRangeEnd: '2026-09-15',
    minDays: 7,
    maxDays: 14,
    cabinClass: 'Economy',
    passengers: 2,
  }

  it('uses dateRangeStart/End as departure window', () => {
    const n = normalizeSearch(base)
    expect(n.departureDateMin).toEqual(d('2026-09-01'))
    expect(n.departureDateMax).toEqual(d('2026-09-15'))
  })

  it('derives return window from range + duration bounds', () => {
    const n = normalizeSearch(base)
    // returnDateMin = departureDateMin + minDays
    expect(n.returnDateMin).toEqual(addDays(d('2026-09-01'), 7))
    // returnDateMax = departureDateMax + maxDays
    expect(n.returnDateMax).toEqual(addDays(d('2026-09-15'), 14))
  })

  it('always uses ROUND_TRIP', () => {
    expect(normalizeSearch(base).tripType).toBe('ROUND_TRIP')
  })

  it('passes passengers as adults', () => {
    expect(normalizeSearch(base).adults).toBe(2)
  })
})

// ─── Anywhere mode ────────────────────────────────────────────────────────────

describe('normalizeSearch — anywhere mode', () => {
  const base: AnywhereSearchParams = {
    mode: 'anywhere',
    origin: 'CGH',
    departureDate: '2026-10-01',
    oneWay: false,
    returnDate: '2026-10-10',
    cabinClass: 'Business',
    passengers: 1,
  }

  it('omits destination when not provided', () => {
    const n = normalizeSearch(base)
    expect(n.destination).toBeUndefined()
  })

  it('includes destination when provided', () => {
    const n = normalizeSearch({ ...base, destination: 'MIA' })
    expect(n.destination).toBe('MIA')
  })

  it('sets departure window to single day', () => {
    const n = normalizeSearch(base)
    expect(n.departureDateMin).toEqual(d('2026-10-01'))
    expect(n.departureDateMax).toEqual(d('2026-10-01'))
  })

  it('maps cabinClass correctly', () => {
    expect(normalizeSearch(base).cabinClass).toBe('BUSINESS')
  })
})

// ─── serializeNormalized ──────────────────────────────────────────────────────

describe('serializeNormalized', () => {
  it('serializes dates as ISO strings', () => {
    const n = normalizeSearch({
      mode: 'exact',
      origin: 'GRU',
      destination: 'LIS',
      departureDate: '2026-08-10',
      oneWay: true,
      cabinClass: 'Economy',
      passengers: 1,
    })
    const s = serializeNormalized(n)
    expect(typeof s['departureDateMin']).toBe('string')
    expect(typeof s['departureDateMax']).toBe('string')
    // ISO string sanity
    expect(new Date(s['departureDateMin'] as string).getUTCFullYear()).toBe(2026)
  })

  it('omits undefined return dates', () => {
    const n = normalizeSearch({
      mode: 'exact',
      origin: 'GRU',
      destination: 'LIS',
      departureDate: '2026-08-10',
      oneWay: true,
      cabinClass: 'Economy',
      passengers: 1,
    })
    const s = serializeNormalized(n)
    expect(s['returnDateMin']).toBeUndefined()
    expect(s['returnDateMax']).toBeUndefined()
  })

  it('omits destination when absent (anywhere mode)', () => {
    const n = normalizeSearch({
      mode: 'anywhere',
      origin: 'GRU',
      departureDate: '2026-10-01',
      oneWay: false,
      cabinClass: 'Economy',
      passengers: 1,
    })
    const s = serializeNormalized(n)
    expect('destination' in s).toBe(false)
  })
})
