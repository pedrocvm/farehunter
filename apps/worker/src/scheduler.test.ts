/**
 * Tests for scheduler.ts — one-shot mode only.
 *
 * The loop mode is NOT tested here to avoid infinite loops in CI.
 * Instead, startLoop is tested with a very short interval and a manual stop.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { AdapterRegistry } from '@farehunter/adapters'

// Mock job-runner to isolate scheduler logic
vi.mock('./job-runner.js', () => ({
  pickPendingJobIds: vi.fn(),
  runJob: vi.fn(),
}))

import { pickPendingJobIds, runJob } from './job-runner.js'
import { runOnce, startLoop } from './scheduler.js'

function makeRegistry(): AdapterRegistry {
  return {} as AdapterRegistry
}

describe('runOnce', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('processes a batch of jobs and returns', async () => {
    vi.mocked(pickPendingJobIds).mockResolvedValue(['job-1', 'job-2'])
    vi.mocked(runJob).mockResolvedValue({ outcome: 'completed', jobId: 'job-1', faresFound: 3, upserted: 3 })

    await runOnce(makeRegistry())

    expect(pickPendingJobIds).toHaveBeenCalledOnce()
    expect(runJob).toHaveBeenCalledTimes(2)
  })

  it('does nothing when there are no pending jobs', async () => {
    vi.mocked(pickPendingJobIds).mockResolvedValue([])

    await runOnce(makeRegistry())

    expect(runJob).not.toHaveBeenCalled()
  })

  it('processes jobs sequentially (not in parallel)', async () => {
    const order: string[] = []
    vi.mocked(pickPendingJobIds).mockResolvedValue(['a', 'b', 'c'])
    vi.mocked(runJob).mockImplementation(async (id) => {
      order.push(id)
      return { outcome: 'completed', jobId: id, faresFound: 0, upserted: 0 }
    })

    await runOnce(makeRegistry())

    expect(order).toEqual(['a', 'b', 'c'])
  })

  it('continues processing remaining jobs even if one fails', async () => {
    vi.mocked(pickPendingJobIds).mockResolvedValue(['ok-1', 'fail-1', 'ok-2'])
    vi.mocked(runJob)
      .mockResolvedValueOnce({ outcome: 'completed', jobId: 'ok-1', faresFound: 1, upserted: 1 })
      .mockResolvedValueOnce({ outcome: 'failed', jobId: 'fail-1', error: 'boom' })
      .mockResolvedValueOnce({ outcome: 'completed', jobId: 'ok-2', faresFound: 2, upserted: 2 })

    await runOnce(makeRegistry())

    expect(runJob).toHaveBeenCalledTimes(3)
  })
})

describe('startLoop', () => {
  it('stops cleanly when stop() is called immediately', async () => {
    vi.mocked(pickPendingJobIds).mockResolvedValue([])

    const registry = makeRegistry()
    const { stop } = startLoop(registry)

    // stop() should resolve without hanging — the in-progress tick finishes
    // because pickPendingJobIds returns [] (no jobs to run)
    await stop()
  })

  it('does not execute jobs after stop is called', async () => {
    vi.mocked(pickPendingJobIds).mockResolvedValue([])
    vi.mocked(runJob).mockResolvedValue({ outcome: 'completed', jobId: 'x', faresFound: 0, upserted: 0 })

    const { stop } = startLoop(makeRegistry())
    await stop()

    // After stop, no further runJob calls should happen via the loop timer
    const callCount = vi.mocked(runJob).mock.calls.length
    // Wait a short time to confirm no further calls sneak through
    await new Promise((r) => setTimeout(r, 20))
    expect(vi.mocked(runJob).mock.calls.length).toBe(callCount)
  })
})
