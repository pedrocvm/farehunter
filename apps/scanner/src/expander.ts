/**
 * expander.ts
 *
 * Generates the date grid and route variations to scan for a watched route.
 *
 * This is the "aggressive" part of the scanner: instead of searching for one
 * specific date, it fans out across the full calendar to find the cheapest
 * days, date combinations, and nearby alternatives.
 *
 * Exported functions:
 *   expandDepartureDates  — all dates to try for the outbound leg
 *   expandReturnDates     — return dates to pair with a given departure
 *   expandNearbyAirports  — alternative origin/destination IATA codes
 *   buildScanMatrix       — cross-product: all (dep, ret) pairs to check
 */

// ─── Nearby airport clusters ──────────────────────────────────────────────────
// Each entry: { main IATA: [alternative IATAs] }
// The scanner will also try these when the main route returns no results.

const NEARBY: Record<string, string[]> = {
  // Portugal
  LIS: ['OPO', 'FAO'],
  OPO: ['LIS'],
  FAO: ['LIS', 'OPO'],
  // UK
  LHR: ['LGW', 'STN', 'LTN', 'SEN', 'BRS'],
  LGW: ['LHR', 'STN', 'LTN'],
  STN: ['LHR', 'LGW', 'LTN', 'SEN'],
  LTN: ['STN', 'LGW', 'LHR'],
  MAN: ['LPL', 'LBA'],
  // France
  CDG: ['ORY', 'BVA'],
  ORY: ['CDG', 'BVA'],
  BVA: ['ORY', 'CDG'],
  // Spain
  MAD: ['VLC', 'BCN'],
  BCN: ['REU', 'GRO', 'MAD'],
  // Germany
  FRA: ['HHN', 'CGN', 'MUC'],
  MUC: ['NUE', 'FRA'],
  BER: ['SXF'],
  // Italy
  FCO: ['CIA', 'NAP'],
  MXP: ['BGY', 'LIN'],
  BGY: ['MXP', 'LIN'],
  // Netherlands
  AMS: ['EIN', 'RTM'],
  // Brazil
  GRU: ['CGH', 'VCP', 'GIG'],
  CGH: ['GRU', 'VCP'],
  GIG: ['GRU', 'SDU'],
  SDU: ['GIG'],
  REC: ['JPA', 'MCZ'],
  SSA: ['REC', 'MCZ'],
  FOR: ['REC', 'NAT'],
  // USA
  JFK: ['EWR', 'LGA'],
  MIA: ['FLL', 'PBI'],
  LAX: ['BUR', 'SNA', 'LGB', 'ONT'],
}

// ─── Date helpers ─────────────────────────────────────────────────────────────

function addDays(date: Date, days: number): Date {
  const d = new Date(date)
  d.setUTCDate(d.getUTCDate() + days)
  return d
}

function toYMD(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function isWeekend(d: Date): boolean {
  const day = d.getUTCDay()
  return day === 5 || day === 6 || day === 0  // Fri, Sat, Sun
}

function isFriday(d: Date): boolean {
  return d.getUTCDay() === 5
}

// ─── Date expansion strategies ────────────────────────────────────────────────

export type DateStrategy =
  | 'all_days'           // every day in the window (max coverage, expensive)
  | 'weekends'           // Fri/Sat/Sun only
  | 'fridays'            // Fridays only (cheap departure day heuristic)
  | 'specific'           // only the target date ±flex days

export interface ExpandDatesOptions {
  /** Target departure date (or start of range) */
  fromDate: string       // YYYY-MM-DD
  /** End of date range. Defaults to +90 days from fromDate */
  toDate?: string
  strategy?: DateStrategy
  /** For 'specific' strategy: expand ±flexDays around fromDate. Default 3 */
  flexDays?: number
}

/**
 * Generate the list of departure dates to scan.
 * Returns sorted YYYY-MM-DD strings with no duplicates.
 */
export function expandDepartureDates(opts: ExpandDatesOptions): string[] {
  const strategy = opts.strategy ?? 'all_days'
  const from = new Date(opts.fromDate + 'T00:00:00Z')
  const to   = opts.toDate
    ? new Date(opts.toDate + 'T00:00:00Z')
    : addDays(from, 90)

  if (strategy === 'specific') {
    const flex = opts.flexDays ?? 3
    const dates = new Set<string>()
    for (let i = -flex; i <= flex; i++) {
      const d = addDays(from, i)
      if (d >= new Date(Date.UTC(from.getUTCFullYear() - 1, 0, 1))) {
        dates.add(toYMD(d))
      }
    }
    return [...dates].sort()
  }

  const dates: string[] = []
  let cursor = new Date(from)
  while (cursor <= to) {
    const include =
      strategy === 'all_days' ? true :
      strategy === 'weekends'  ? isWeekend(cursor) :
      strategy === 'fridays'   ? isFriday(cursor) :
      true

    if (include) dates.push(toYMD(cursor))
    cursor = addDays(cursor, 1)
  }

  return dates
}

/**
 * Generate candidate return dates for a given departure date.
 *
 * @param departureDate  YYYY-MM-DD
 * @param minNights      minimum trip length (default 2)
 * @param maxNights      maximum trip length (default 14)
 * @param step           step between candidate returns in days (default 1)
 */
export function expandReturnDates(
  departureDate: string,
  minNights = 2,
  maxNights = 14,
  step      = 1,
): string[] {
  const dep = new Date(departureDate + 'T00:00:00Z')
  const dates: string[] = []
  for (let n = minNights; n <= maxNights; n += step) {
    dates.push(toYMD(addDays(dep, n)))
  }
  return dates
}

/**
 * Airports to try as alternatives when the primary route returns no results
 * or produces only expensive fares.
 *
 * Returns [origin alternatives, destination alternatives].
 */
export function expandNearbyAirports(
  origin:      string,
  destination: string,
): { origins: string[]; destinations: string[] } {
  return {
    origins:      NEARBY[origin]      ?? [],
    destinations: NEARBY[destination] ?? [],
  }
}

/**
 * Build a flat list of (departureDate, returnDate?) pairs to scan.
 *
 * @param departures  output of expandDepartureDates
 * @param minNights   minimum stay if building round-trip pairs; 0 = one-way only
 * @param maxNights   maximum stay
 */
export function buildScanMatrix(
  departures: string[],
  minNights:  number,
  maxNights:  number,
): Array<{ departureDate: string; returnDate?: string }> {
  if (maxNights === 0) {
    return departures.map((d) => ({ departureDate: d }))
  }

  const pairs: Array<{ departureDate: string; returnDate?: string }> = []
  for (const dep of departures) {
    const returns = expandReturnDates(dep, minNights, maxNights)
    for (const ret of returns) {
      pairs.push({ departureDate: dep, returnDate: ret })
    }
    // Also include the one-way option
    pairs.push({ departureDate: dep })
  }
  return pairs
}
