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
import { COUNTRY_PT } from '@/lib/country-names'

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

type IndexedAirport = {
  airport:       AirportOption
  normCode:      string   // IATA code, lowercased, accent-stripped
  normName:      string   // airport name
  normCity:      string   // city name (English)
  normCountry:   string   // country name (English)
  normCountryPt: string   // country name (Portuguese) — enables "Brasil", "Alemanha", etc.
  normCC:        string   // 2-letter country code
  importance:    number   // 0–100 hub importance, used as tiebreaker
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

// ─── Airport importance scores (hub priority) ─────────────────────────────────
//
// Used as a tiebreaker when multiple airports match a query at equal relevance
// (most common during country searches). Higher = more important hub.
// Only the top ~200 busiest airports are listed; all others default to 0.

const AIRPORT_IMPORTANCE: Readonly<Record<string, number>> = {
  // ── Brazil ──────────────────────────────────────────────
  GRU: 96, CGH: 91, GIG: 88, SDU: 82, BSB: 80,
  SSA: 72, REC: 70, FOR: 68, CWB: 65, POA: 63,
  BEL: 58, MAO: 55, VCP: 52, FLN: 49, NAT: 46,
  MCZ: 42, CGB: 38, GYN: 35, THE: 32, JPA: 30,
  AJU: 28, PMW: 25, IMP: 22, IGU: 45, PVH: 20,
  // ── Europe ──────────────────────────────────────────────
  LHR: 100, CDG: 98, FRA: 96, AMS: 94, MAD: 92,
  BCN: 90,  FCO: 88, MUC: 87, ZRH: 84, VIE: 82,
  LIS: 80,  OPO: 68, ORY: 76, BRU: 74, CPH: 72,
  ARN: 70,  HEL: 68, OSL: 66, DUB: 64, MAN: 62,
  LGW: 60,  STN: 56, BHX: 52, EDI: 50, GVA: 54,
  NCE: 52,  MXP: 78, BGY: 48, ATH: 60, IST: 90,
  SAW: 55,  WAW: 52, PRG: 50, BUD: 48, BEG: 40,
  OTP: 42,  SOF: 38, VIL: 30, TXL: 58, DUS: 56,
  HAM: 54,  CGN: 50, STR: 44, PMI: 65, AGP: 62,
  ALC: 55,  IBZ: 50, TFS: 60, LPA: 58, SVQ: 48,
  MRS: 50,  TLS: 46, BOD: 48, LYS: 50, NTE: 44,
  // ── North America ────────────────────────────────────────
  ATL: 100, LAX: 98, ORD: 97, DFW: 96, DEN: 94,
  JFK: 93,  SFO: 92, SEA: 88, LAS: 86, MCO: 84,
  MIA: 90,  CLT: 82, EWR: 80, PHX: 78, BOS: 76,
  MSP: 74,  DTW: 72, IAH: 70, LGA: 68, FLL: 66,
  BWI: 62,  SAN: 64, IAD: 60, DCA: 58, TPA: 54,
  AUS: 52,  HOU: 48, SJC: 46, PDX: 50, SLC: 52,
  YYZ: 90,  YVR: 76, YUL: 72, YYC: 62, YOW: 55,
  MEX: 88,  CUN: 75, GDL: 65, MTY: 60,
  // ── South America ────────────────────────────────────────
  EZE: 88, AEP: 72, SCL: 85, BOG: 84, MDE: 66,
  CLO: 60, LIM: 82, UIO: 70, GYE: 62, MVD: 64,
  CCS: 70, PTY: 76, SJO: 68, GUA: 65, SAL: 62,
  // ── Asia Pacific ─────────────────────────────────────────
  DXB: 100, DOH: 94, AUH: 88, SIN: 98, HKG: 96,
  NRT: 94,  HND: 92, ICN: 92, PEK: 90, PVG: 88,
  BKK: 86,  DMK: 70, KUL: 82, CGK: 80, DPS: 72,
  DEL: 88,  BOM: 85, MAA: 70, BLR: 72, HYD: 68,
  SYD: 94,  MEL: 88, BNE: 76, PER: 72, ADL: 65,
  AKL: 78,  CHC: 60,
  // ── Africa & Middle East ─────────────────────────────────
  JNB: 88, CPT: 80, DUR: 62, LOS: 76, ABV: 60,
  CMN: 70, TUN: 62, ALG: 60, CAI: 82, NBO: 72,
  ADD: 68, DAR: 60, ACC: 62, ABJ: 58, DKR: 56,
  EBB: 50, CMQ: 45, TLV: 76, AMM: 68, BEY: 62,
  KWI: 72, BAH: 70, MCT: 66, RUH: 80,
}

// ─── Normalisation ────────────────────────────────────────────────────────────

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
}

// ─── Data loading ─────────────────────────────────────────────────────────────

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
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

  const cityMap    = new Map<string, string>()
  const countryMap = new Map<string, string>()

  for (const c of rawCities)    cityMap.set(c.code, c.name)
  for (const c of rawCountries) countryMap.set(c.code, c.name)

  const index: IndexedAirport[] = []

  for (const raw of rawAirports) {
    if (
      raw.iata_type !== 'airport' ||
      !raw.flightable ||
      !raw.code ||
      !/^[A-Z]{3}$/.test(raw.code)
    ) continue

    const cityName    = cityMap.get(raw.city_code)       ?? raw.city_code
    const countryName = countryMap.get(raw.country_code) ?? raw.country_code
    const countryPt   = COUNTRY_PT[raw.country_code]     ?? countryName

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
      normCode:      normalize(raw.code),
      normName:      normalize(raw.name),
      normCity:      normalize(cityName),
      normCountry:   normalize(countryName),
      normCountryPt: normalize(countryPt),
      normCC:        normalize(raw.country_code),
      importance:    AIRPORT_IMPORTANCE[raw.code] ?? 0,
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
//
// Returns a relevance score 0–100. 0 = no match.
//
// Priority:
//   100  Exact IATA code        (e.g. "lis" → LIS)
//    85  IATA prefix            (e.g. "li"  → LIS, LIM)
//    78  Exact city (EN)
//    75  Exact country PT       (e.g. "brasil" → all BR airports)
//    70  Exact country EN       (e.g. "brazil" → all BR airports)
//    68  City starts-with (EN)
//    62  Airport name starts-with
//    55  Exact country code     (e.g. "br", "pt")
//    48  City contains (EN)
//    42  Airport name contains
//    32  Country PT starts-with
//    28  Country EN starts-with
//    22  Country PT contains
//    18  Country EN contains

function score(entry: IndexedAirport, q: string): number {
  if (entry.normCode === q)                return 100
  if (entry.normCode.startsWith(q))        return 85
  if (entry.normCity === q)                return 78
  if (entry.normCountryPt === q)           return 75
  if (entry.normCountry === q)             return 70
  if (entry.normCity.startsWith(q))        return 68
  if (entry.normName.startsWith(q))        return 62
  if (entry.normCC === q)                  return 55
  if (entry.normCity.includes(q))          return 48
  if (entry.normName.includes(q))          return 42
  if (entry.normCountryPt.startsWith(q))   return 32
  if (entry.normCountry.startsWith(q))     return 28
  if (entry.normCountryPt.includes(q))     return 22
  if (entry.normCountry.includes(q))       return 18
  return 0
}

// ─── Public API ───────────────────────────────────────────────────────────────

export async function searchAirports(
  query: string,
  limit = 12,
): Promise<AirportOption[]> {
  const trimmed = query.trim()
  if (trimmed.length < 2) return []

  const index = await getIndex()
  const q     = normalize(trimmed)

  const scored = index
    .map((entry) => ({ entry, s: score(entry, q) }))
    .filter((x) => x.s > 0)

  scored.sort((a, b) => {
    const sd = b.s - a.s
    if (sd !== 0) return sd
    // Equal score: prefer higher-importance hubs
    return b.entry.importance - a.entry.importance
  })

  return scored.slice(0, limit).map((x) => x.entry.airport)
}

export async function getAirportByCode(iataCode: string): Promise<AirportOption | null> {
  if (!iataCode || !/^[A-Z]{3}$/i.test(iataCode)) return null
  const index = await getIndex()
  const upper = iataCode.toUpperCase()
  return index.find((e) => e.airport.iataCode === upper)?.airport ?? null
}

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
