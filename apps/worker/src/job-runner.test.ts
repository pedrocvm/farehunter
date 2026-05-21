/**
 * Tests for job-runner.ts
 *
 * All DB calls are mocked — no DB connection required.
 * No loops run — each test exercises a single runJob() call.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NormalizedFareResult } from '@farehunter/core'
import type { AdapterRegistry } from '@farehunter/adapters'

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock('@farehunter/db', () => {
  const updateMany = vi.fn()
  const findUnique = vi.fn()
  const update     = vi.fn()

  return {
    prisma: {
      searchJob: { updateMany, findUnique, update },
      airline:   { upsert: vi.fn() },
      fareResult: { upsert: vi.fn().mockResolvedValue({ id: 'fare-1' }) },
      fareSegment: { deleteMany: vi.fn(), createMany: vi.fn() },
      $transaction: vi.fn().mockImplementation((fn: (tx: unknown) => Promise<unknown>) => {
        // Execute the transaction callback with the same mock prisma
        const txMock = {
          fareResult:  { upsert: vi.fn().mockResolvedValue({ id: 'fare-1' }) },
          fareSegment: { deleteMany: vi.fn(), createMany: vi.fn() },
        }
        return fn(txMock)
      }),
    },
  }
})

// Import after mocks are established
import { prisma } from '@farehunter/db'
import { runJob, pickPendingJobIds } from './job-runner.js'

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makeJob(overrides: Record<string, unknown> = {}) {
  return {
    id: 'job-1',
    routeId: 'route-1',
    cabinClass: 'ECONOMY',
    tripType: 'ONE_WAY',
    departureDateMin: new Date('2026-07-15'),
    returnDateMin: null,
    adults: 1,
    children: 0,
    infants: 0,
    route:   { originCode: 'GRU', destinationCode: 'LIS' },
    adapter: { name: 'travelpayouts' },
    ...overrides,
  }
}

function makeFare(overrides: Partial<NormalizedFareResult> = {}): NormalizedFareResult {
  return {
    id: 'f1',
    routeOrigin: 'GRU',
    routeDestination: 'LIS',
    airlineCode: 'TP',
    cabinClass: 'ECONOMY',
    tripType: 'ONE_WAY',
    departureAt: '2026-07-15T10:00:00Z',
    stops: 0,
    price: 450,
    currency: 'USD',
    status: 'UNVERIFIED',
    alertLevel: 'NORMAL',
    resultHash: 'abc123abc123abc123abc123abc12312',
    source: 'travelpayouts',
    fetchedAt: new Date().toISOString(),
    segments: [],
    ...overrides,
  }
}

function makeRegistry(fares: NormalizedFareResult[] = [makeFare()], adapterName = 'travelpayouts') {
  return {
    get: vi.fn((name: string) =>
      name === adapterName
        ? { name: adapterName, search: vi.fn().mockResolvedValue(fares), healthCheck: vi.fn() }
        : undefined,
    ),
  } as unknown as AdapterRegistry
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('runJob', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns skipped when job is already claimed by another worker', async () => {
    vi.mocked(prisma.searchJob.updateMany).mockResolvedValue({ count: 0 })

    const result = await runJob('job-1', makeRegistry())

    expect(result.outcome).toBe('skipped')
  })

  it('returns no_adapter when registry has no matching adapter', async () => {
    vi.mocked(prisma.searchJob.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.searchJob.findUnique).mockResolvedValue(makeJob() as never)
    vi.mocked(prisma.searchJob.update).mockResolvedValue({} as never)

    const emptyRegistry = { get: vi.fn().mockReturnValue(undefined) } as unknown as AdapterRegistry
    const result = await runJob('job-1', emptyRegistry)

    expect(result.outcome).toBe('no_adapter')
    // Job should be marked FAILED
    expect(prisma.searchJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'FAILED' }),
      }),
    )
  })

  it('completes successfully and marks job COMPLETED', async () => {
    vi.mocked(prisma.searchJob.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.searchJob.findUnique).mockResolvedValue(makeJob() as never)
    vi.mocked(prisma.searchJob.update).mockResolvedValue({} as never)
    vi.mocked(prisma.airline.upsert).mockResolvedValue({} as never)

    const fares = [makeFare()]
    const result = await runJob('job-1', makeRegistry(fares))

    expect(result.outcome).toBe('completed')
    if (result.outcome === 'completed') {
      expect(result.faresFound).toBe(1)
    }

    expect(prisma.searchJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'COMPLETED', resultsFound: 1 }),
      }),
    )
  })

  it('completes with zero fares when adapter returns empty', async () => {
    vi.mocked(prisma.searchJob.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.searchJob.findUnique).mockResolvedValue(makeJob() as never)
    vi.mocked(prisma.searchJob.update).mockResolvedValue({} as never)

    const result = await runJob('job-1', makeRegistry([]))

    expect(result.outcome).toBe('completed')
    if (result.outcome === 'completed') {
      expect(result.faresFound).toBe(0)
      expect(result.upserted).toBe(0)
    }
  })

  it('marks job FAILED when adapter throws', async () => {
    vi.mocked(prisma.searchJob.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.searchJob.findUnique).mockResolvedValue(makeJob() as never)
    vi.mocked(prisma.searchJob.update).mockResolvedValue({} as never)

    const failingRegistry = {
      get: vi.fn().mockReturnValue({
        name: 'travelpayouts',
        search: vi.fn().mockRejectedValue(new Error('API down')),
        healthCheck: vi.fn(),
      }),
    } as unknown as AdapterRegistry

    const result = await runJob('job-1', failingRegistry)

    expect(result.outcome).toBe('failed')
    if (result.outcome === 'failed') {
      expect(result.error).toContain('API down')
    }

    expect(prisma.searchJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'FAILED' }),
      }),
    )
  })

  it('uses departureDateMin as departureDate for FlightSearchInput', async () => {
    vi.mocked(prisma.searchJob.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.searchJob.findUnique).mockResolvedValue(
      makeJob({ departureDateMin: new Date('2026-09-01') }) as never,
    )
    vi.mocked(prisma.searchJob.update).mockResolvedValue({} as never)
    vi.mocked(prisma.airline.upsert).mockResolvedValue({} as never)

    const searchMock = vi.fn().mockResolvedValue([])
    const registry = {
      get: vi.fn().mockReturnValue({ name: 'travelpayouts', search: searchMock, healthCheck: vi.fn() }),
    } as unknown as AdapterRegistry

    await runJob('job-1', registry)

    expect(searchMock).toHaveBeenCalledWith(
      expect.objectContaining({ departureDate: '2026-09-01' }),
    )
  })

  it('includes returnDate when returnDateMin is set', async () => {
    vi.mocked(prisma.searchJob.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.searchJob.findUnique).mockResolvedValue(
      makeJob({
        departureDateMin: new Date('2026-07-15'),
        returnDateMin:    new Date('2026-07-29'),
        tripType: 'ROUND_TRIP',
      }) as never,
    )
    vi.mocked(prisma.searchJob.update).mockResolvedValue({} as never)
    vi.mocked(prisma.airline.upsert).mockResolvedValue({} as never)

    const searchMock = vi.fn().mockResolvedValue([])
    const registry = {
      get: vi.fn().mockReturnValue({ name: 'travelpayouts', search: searchMock, healthCheck: vi.fn() }),
    } as unknown as AdapterRegistry

    await runJob('job-1', registry)

    expect(searchMock).toHaveBeenCalledWith(
      expect.objectContaining({ returnDate: '2026-07-29' }),
    )
  })
})

// ─── pickPendingJobIds ────────────────────────────────────────────────────────

describe('pickPendingJobIds', () => {
  it('returns job IDs sorted by priority and createdAt', async () => {
    vi.mocked(prisma.searchJob as unknown as { findMany: ReturnType<typeof vi.fn> }).findMany =
      vi.fn().mockResolvedValue([{ id: 'job-1' }, { id: 'job-2' }])

    const ids = await pickPendingJobIds(10)
    expect(ids).toEqual(['job-1', 'job-2'])
  })

  it('returns empty array when no pending jobs', async () => {
    vi.mocked(prisma.searchJob as unknown as { findMany: ReturnType<typeof vi.fn> }).findMany =
      vi.fn().mockResolvedValue([])

    const ids = await pickPendingJobIds(10)
    expect(ids).toEqual([])
  })
})
