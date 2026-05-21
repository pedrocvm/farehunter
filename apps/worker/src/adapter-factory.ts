/**
 * Adapter factory — selects the correct AirlineAdapter implementation
 * based on the FARE_PROVIDER environment variable.
 *
 * FARE_PROVIDER=travelpayouts  → TravelpayoutsFareAdapter (real API, requires credentials)
 * FARE_PROVIDER=mock (default) → MockAirlineAdapter
 *
 * Security: Travelpayouts credentials are read from env vars here — they never
 * leave the server process and are never passed to the client.
 */

import {
  AdapterRegistry,
  MockAirlineAdapter,
  TravelpayoutsFareAdapter,
} from '@farehunter/adapters'
import { logger } from '@farehunter/core'

export function buildRegistry(): AdapterRegistry {
  const registry = new AdapterRegistry()
  const provider = process.env['FARE_PROVIDER'] ?? 'mock'

  if (provider === 'travelpayouts') {
    logger.info('adapter-factory: registering TravelpayoutsFareAdapter')
    registry.register(TravelpayoutsFareAdapter.fromEnv())
  } else {
    logger.info('adapter-factory: registering MockAirlineAdapter (FARE_PROVIDER not set or "mock")')
    registry.register(new MockAirlineAdapter('mock'))
  }

  return registry
}
