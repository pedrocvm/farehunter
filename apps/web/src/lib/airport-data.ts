/**
 * Server-only airport data layer.
 *
 * Sources: three public Travelpayouts endpoints (no API key required).
 *   https://api.travelpayouts.com/data/en/airports.json
 *   https://api.travelpayouts.com/data/en/cities.json
 *   https://api.travelpayouts.com/data/en/countries.json
 *
 * Data is fetched once and cached in `globalThis` for the lifetime of the
 * server process (24-hour TTL). This avoids hammering the provider on every
 * search request while staying current enough for airport data.
 *
 * DO NOT import this file from client components — it uses Node.js globals
 * and must run exclusively on the server.
 */

import type { AirportOption } from '@/lib/airport-types'

// ─── Travelpayouts raw shapes ─────────────────────────────────────────────────

type RawAirport = {
  code:         string
  name:         string
  city_code:    string
  country_code: string
  iata_type:    string   // "airport" | "railway" | "bus_station" | …
  flightable:   boolean
  time_zone:    string
  coordinates:  { lat: number; lon: number } | null
}

type RawCity = {
  code:         string
  name:         string
  country_code: string
}

type RawCountry = {
  code: string
  name: string
}

// ─── Pre-processed search entry ───────────────────────────────────────────────

/** All searchable strings are pre-normalized once at load time. */
type IndexedAirport = {
  airport:    AirportOption
  normCode:   string   // IATA code, lowercased, accent-stripped
  normName:   string   // airport name
  normCity:   string   // city name
  normCountry: string  // country name
  normCC:     string   // country code
}

// ─── Module-level cache (globalThis survives Next.js hot-reload in dev) ────────

type Cache = {
  index:    IndexedAirport[]
  loadedAt: number
}

const CACHE_KEY = '__farehunter_airport_cache__'
const CACHE_TTL = 24 * 60 * 60 * 1000   // 24 hours
const BASE_URL  = 'https://api.travelpayouts.com/data/en'

function getCache(): Cache | undefined {
  return (globalThis as Record<string, unknown>)[CACHE_KEY] as Cache | undefined
}

function setCache(c: Cache): void {
  (globalThis as Record<string, unknown>)[CACHE_KEY] = c
}

// ─── Normalisation ────────────────────────────────────────────────────────────

/**
 * Lowercase + remove diacritics. Applied to both index strings and the query
 * so that "Lisb" matches "Lisbon" and "Duesseldorf" matches "Düsseldorf".
 */
function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
}

// ─── Data loading ─────────────────────────────────────────────────────────────

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    // 10-second timeout via AbortSignal (Node 18+)
    signal: AbortSignal.timeout(10_000),
    // Cache at the HTTP level for 6 hours to reduce bandwidth
    next: { revalidate: 21_600 },
  } as RequestInit)

  if (!res.ok) throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`)
  return res.json() as Promise<T>
}

async function buildIndex(): Promise<IndexedAirport[]> {
  const [rawAirports, rawCities, rawCountries] = await Promise.all([
    fetchJson<RawAirport[]>(`${BASE_URL}/airports.json`),
    fetchJson<RawCity[]>(`${BASE_URL}/cities.json`),
    fetchJson<RawCountry[]>(`${BASE_URL}/countries.json`),
  ])

  // Build lookup maps once
  const cityMap    = new Map<string, string>()
  const countryMap = new Map<string, string>()

  for (const c of rawCities)    cityMap.set(c.code, c.name)
  for (const c of rawCountries) countryMap.set(c.code, c.name)

  const index: IndexedAirport[] = []

  for (const raw of rawAirports) {
    // Only real, flyable airports with valid 3-letter IATA codes
    if (
      raw.iata_type !== 'airport' ||
      !raw.flightable ||
      !raw.code ||
      !/^[A-Z]{3}$/.test(raw.code)
    ) continue

    const cityName    = cityMap.get(raw.city_code)    ?? raw.city_code
    const countryName = countryMap.get(raw.country_code) ?? raw.country_code

    const airport: AirportOption = {
      id:          raw.code,
      iataCode:    raw.code,
      name:        raw.name,
      city:        cityName,
      country:     countryName,
      countryCode: raw.country_code,
      timezone:    raw.time_zone || undefined,
      latitude:    raw.coordinates?.lat,
      longitude:   raw.coordinates?.lon,
    }

    index.push({
      airport,
      normCode:    normalize(raw.code),
      normName:    normalize(raw.name),
      normCity:    normalize(cityName),
      normCountry: normalize(countryName),
      normCC:      normalize(raw.country_code),
    })
  }

  return index
}

async function getIndex(): Promise<IndexedAirport[]> {
  const cached = getCache()
  if (cached && Date.now() - cached.loadedAt < CACHE_TTL) {
    return cached.index
  }

  const index = await buildIndex()
  setCache({ index, loadedAt: Date.now() })
  return index
}

// ─── Scoring ──────────────────────────────────────────────────────────────────

/**
 * Returns a relevance score (0–100) for a pre-indexed airport given a
 * normalized query string. Higher = better match. 0 = not a match.
 *
 * Priority order:
 *   1. Exact IATA match (e.g. "lis" → LIS)
 *   2. IATA prefix (e.g. "li" → LIS, LIM…)
 *   3. Exact city name
 *   4. City name starts-with
 *   5. Airport name starts-with
 *   6. Exact country code (e.g. "pt", "br")
 *   7. Airport name contains
 *   8. City name contains
 *   9. Country name starts-with
 *  10. Country name contains
 */
function score(entry: IndexedAirport, q: string): number {
  if (entry.normCode === q)          return 100
  if (entry.normCode.startsWith(q))  return 85
  if (entry.normCity === q)          return 78
  if (entry.normCity.startsWith(q))  return 68
  if (entry.normName.startsWith(q))  return 62
  if (entry.normCC === q)            return 55
  if (entry.normName.includes(q))    return 42
  if (entry.normCity.includes(q))    return 36
  if (entry.normCountry.startsWith(q)) return 28
  if (entry.normCountry.includes(q)) return 18
  return 0
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Searches airports by any combination of:
 *   - IATA code (e.g. "LIS", "gru")
 *   - City name (e.g. "Lisbon", "São Paulo")
 *   - Airport name (e.g. "Gatwick", "Heathrow")
 *   - Country code (e.g. "PT", "br")
 *   - Country name (e.g. "Portugal", "Brazil")
 *
 * Returns up to `limit` results sorted by relevance.
 * Returns [] when query is shorter than 2 characters.
 *
 * Throws if the Travelpayouts endpoints are unreachable — callers should
 * handle the error and return a 503.
 */
export async function searchAirports(
  query: string,
  limit = 10,
): Promise<AirportOption[]> {
  const trimmed = query.trim()
  if (trimmed.length < 2) return []

  const index = await getIndex()
  const q     = normalize(trimmed)

  return index
    .map((entry) => ({ entry, s: score(entry, q) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.entry.airport)
}

/**
 * Returns a single airport by exact IATA code, or null if not found.
 * Used by the combobox to resolve an IATA code loaded from URL state.
 */
export async function getAirportByCode(
  iataCode: string,
): Promise<AirportOption | null> {
  if (!iataCode || !/^[A-Z]{3}$/i.test(iataCode)) return null

  const index = await getIndex()
  const upper = iataCode.toUpperCase()
  return index.find((e) => e.airport.iataCode === upper)?.airport ?? null
}

/**
 * Batch-resolves a set of IATA codes to AirportOption objects.
 * Returns a Map keyed by the original (uppercased) IATA code.
 * Missing codes are simply absent from the map.
 */
export async function getAirportsByCode(
  iataCodes: string[],
): Promise<Map<string, AirportOption>> {
  const result = new Map<string, AirportOption>()
  if (iataCodes.length === 0) return result

  const index = await getIndex()
  const upper = new Set(iataCodes.map((c) => c.toUpperCase()))

  for (const entry of index) {
    if (upper.has(entry.airport.iataCode)) {
      result.set(entry.airport.iataCode, entry.airport)
    }
  }

  return result
}
