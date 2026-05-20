/**
 * Search request normalization layer.
 *
 * Converts the validated frontend SearchParams (3 modes: exact, flexible,
 * anywhere) into a single canonical NormalizedSearch shape that the database
 * layer and downstream workers understand.
 *
 * Rules:
 *  - exact mode    : departureDateMin === departureDateMax (single day)
 *  - flexible mode : departure window = [dateRangeStart, dateRangeEnd]
 *                    return window = [rangeStart+minDays, rangeEnd+maxDays]
 *  - anywhere mode : same as exact; destination may be absent
 *  - oneWay:true   → tripType ONE_WAY,  no return window
 *  - oneWay:false  → tripType ROUND_TRIP; return window set when date present
 *  - cabinClass and tripType are normalised to DB enum strings so callers
 *    can pass them straight to Prisma without an additional mapping.
 */

import type {
  SearchParams,
  ExactSearchParams,
  FlexibleSearchParams,
  AnywhereSearchParams,
  SearchMode,
} from '@/lib/search-schema'

// ─── Internal canonical type ──────────────────────────────────────────────────

export type CabinClassDb   = 'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST'
export type TripTypeDb     = 'ONE_WAY' | 'ROUND_TRIP'

export type NormalizedSearch = {
  /** Original search mode, kept for routing logic. */
  mode:             SearchMode
  /** IATA origin code (always uppercase, 3 letters). */
  origin:           string
  /** IATA destination code; absent for "anywhere" with no preference. */
  destination?:     string
  /** Prisma CabinClass enum string. */
  cabinClass:       CabinClassDb
  /** Prisma TripType enum string. */
  tripType:         TripTypeDb
  /** Number of adult passengers. */
  adults:           number
  /** Earliest acceptable departure date (start of day UTC). */
  departureDateMin: Date
  /** Latest acceptable departure date (start of day UTC). */
  departureDateMax: Date
  /** Earliest acceptable return date (undefined for one-way / open return). */
  returnDateMin?:   Date
  /** Latest acceptable return date. */
  returnDateMax?:   Date
}

// ─── Lookup maps ──────────────────────────────────────────────────────────────

const CABIN_CLASS_MAP: Record<string, CabinClassDb> = {
  'Economy':         'ECONOMY',
  'Premium Economy': 'PREMIUM_ECONOMY',
  'Business':        'BUSINESS',
  'First':           'FIRST',
}

// ─── Date helpers ─────────────────────────────────────────────────────────────

/** Parses an ISO date string and zeros the time component (midnight UTC). */
function startOfDayUtc(iso: string): Date {
  const d = new Date(iso)
  d.setUTCHours(0, 0, 0, 0)
  return d
}

/** Adds calendar days to a Date, returning a new Date. */
function addDays(date: Date, days: number): Date {
  const d = new Date(date)
  d.setUTCDate(d.getUTCDate() + days)
  return d
}

// ─── Mode-specific normalizers ────────────────────────────────────────────────

function normalizeExact(p: ExactSearchParams): NormalizedSearch {
  const dep = startOfDayUtc(p.departureDate)
  const tripType: TripTypeDb = p.oneWay ? 'ONE_WAY' : 'ROUND_TRIP'

  const returnWindow =
    !p.oneWay && p.returnDate
      ? { returnDateMin: startOfDayUtc(p.returnDate), returnDateMax: startOfDayUtc(p.returnDate) }
      : {}

  return {
    mode:             'exact',
    origin:           p.origin,
    destination:      p.destination,
    cabinClass:       CABIN_CLASS_MAP[p.cabinClass] ?? 'ECONOMY',
    tripType,
    adults:           p.passengers,
    departureDateMin: dep,
    departureDateMax: dep,
    ...returnWindow,
  }
}

function normalizeFlexible(p: FlexibleSearchParams): NormalizedSearch {
  const depMin = startOfDayUtc(p.dateRangeStart)
  const depMax = startOfDayUtc(p.dateRangeEnd)

  // Return window: earliest possible return = earliest departure + minDays
  //                latest possible return   = latest departure  + maxDays
  const retMin = addDays(depMin, p.minDays)
  const retMax = addDays(depMax, p.maxDays)

  return {
    mode:             'flexible',
    origin:           p.origin,
    destination:      p.destination,
    cabinClass:       CABIN_CLASS_MAP[p.cabinClass] ?? 'ECONOMY',
    tripType:         'ROUND_TRIP', // flexible mode always implies return
    adults:           p.passengers,
    departureDateMin: depMin,
    departureDateMax: depMax,
    returnDateMin:    retMin,
    returnDateMax:    retMax,
  }
}

function normalizeAnywhere(p: AnywhereSearchParams): NormalizedSearch {
  const dep = startOfDayUtc(p.departureDate)
  const tripType: TripTypeDb = p.oneWay ? 'ONE_WAY' : 'ROUND_TRIP'

  const returnWindow =
    !p.oneWay && p.returnDate
      ? { returnDateMin: startOfDayUtc(p.returnDate), returnDateMax: startOfDayUtc(p.returnDate) }
      : {}

  return {
    mode:             'anywhere',
    origin:           p.origin,
    ...(p.destination && { destination: p.destination }),
    cabinClass:       CABIN_CLASS_MAP[p.cabinClass] ?? 'ECONOMY',
    tripType,
    adults:           p.passengers,
    departureDateMin: dep,
    departureDateMax: dep,
    ...returnWindow,
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Converts a validated SearchParams union into a NormalizedSearch object.
 * Input must already be valid (call validateSearch before this).
 */
export function normalizeSearch(params: SearchParams): NormalizedSearch {
  switch (params.mode) {
    case 'exact':    return normalizeExact(params)
    case 'flexible': return normalizeFlexible(params)
    case 'anywhere': return normalizeAnywhere(params)
  }
}

/** Serializes a NormalizedSearch for inclusion in JSON API responses. */
export function serializeNormalized(n: NormalizedSearch): Record<string, unknown> {
  return {
    mode:             n.mode,
    origin:           n.origin,
    ...(n.destination && { destination: n.destination }),
    cabinClass:       n.cabinClass,
    tripType:         n.tripType,
    adults:           n.adults,
    departureDateMin: n.departureDateMin.toISOString(),
    departureDateMax: n.departureDateMax.toISOString(),
    ...(n.returnDateMin && { returnDateMin: n.returnDateMin.toISOString() }),
    ...(n.returnDateMax && { returnDateMax: n.returnDateMax.toISOString() }),
  }
}
