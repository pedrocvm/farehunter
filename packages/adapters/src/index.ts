export { RyanairFareAdapter } from './ryanair/index.js'
export type { RyanairConfig } from './ryanair/index.js'

export { WizzairFareAdapter } from './wizzair/index.js'
export type { WizzConfig, WizzFareEntry, WizzFarechartResponse } from './wizzair/index.js'

export { TapFareAdapter } from './tap/index.js'
export type { TapConfig, TapCalendarEntry, TapCalendarRequest, TapCalendarResponse } from './tap/index.js'

export { KiwiFareAdapter } from './kiwi/index.js'
export type { KiwiConfig, KiwiFlight, KiwiSearchResponse, KiwiSearchInput } from './kiwi/index.js'

// TapFareAdapter lives in apps/scanner (Playwright — not safe to bundle via Next.js).
// MockAirlineAdapter removed — only real provider data is allowed.
// TravelpayoutsFareAdapter removed — aggregator cache, inaccurate.

export { AdapterRegistry } from './registry.js'
export { AdapterError } from './errors.js'
export type { AdapterErrorCode } from './errors.js'

export { FlightSearchInputSchema } from './types.js'
export type { AirlineAdapter, AdapterHealthResult, FlightSearchInput, NormalizedFareResult } from './types.js'
