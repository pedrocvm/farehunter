/**
 * job-runner.ts
 *
 * Executes a single SearchJob end-to-end:
 *   1. Atomically claims the job (PENDING → RUNNING) — prevents duplicate work
 *      from concurrent worker instances.
 *   2. Resolves the fare adapter for this job from the registry.
 *   3. Builds a FlightSearchInput from the job's route + parameters.
 *   4. Calls the adapter to get NormalizedFareResult[].
 *   5. Persists results via fare-persister.
 *   6. Marks the job COMPLETED (or FAILED on error).
 *
 * Returns a JobRunResult describing what happened.
 */

import { prisma } from '@farehunter/db'
import { logger } from '@farehunter/core'
import type { FlightSearchInput } from '@farehunter/core'
import type { AdapterRegistry } from '@farehunter/adapters'
import { AdapterError } from '@farehunter/adapters'
import { persistFares } from './fare-persister.js'

export type JobRunResult =
  | { outcome: 'skipped'; reason: string }
  | { outcome: 'no_adapter'; adapterName: string }
  | { outcome: 'completed'; jobId: string; faresFound: number; upserted: number }
  | { outcome: 'failed'; jobId: string; error: string }

/**
 * Run one SearchJob identified by `jobId`.
 */
export async function runJob(
  jobId: string,
  registry: AdapterRegistry,
): Promise<JobRunResult> {
  // ─── 1. Atomic claim ──────────────────────────────────────────────────────
  const claimed = await prisma.searchJob.updateMany({
    where: { id: jobId, status: 'PENDING' },
    data: {
      status: 'RUNNING',
      startedAt: new Date(),
      attempts: { increment: 1 },
    },
  })

  if (claimed.count === 0) {
    // Another worker instance claimed it first, or status changed
    return { outcome: 'skipped', reason: 'job no longer PENDING when claimed' }
  }

  // ─── 2. Load job with route and adapter info ──────────────────────────────
  const job = await prisma.searchJob.findUnique({
    where: { id: jobId },
    include: {
      route: { select: { originCode: true, destinationCode: true } },
      adapter: { select: { name: true } },
    },
  })

  if (!job) {
    // Should not happen, but guard anyway
    return { outcome: 'skipped', reason: 'job not found after claim' }
  }

  logger.info(
    {
      jobId: job.id,
      route: `${job.route.originCode}-${job.route.destinationCode}`,
      adapter: job.adapter.name,
      cabinClass: job.cabinClass,
    },
    'job-runner: starting job',
  )

  // ─── 3. Resolve adapter ───────────────────────────────────────────────────
  const adapter = registry.get(job.adapter.name)

  if (!adapter) {
    const errorMessage = `No adapter registered for name "${job.adapter.name}"`
    await markFailed(job.id, errorMessage)
    logger.warn({ jobId: job.id, adapterName: job.adapter.name }, 'job-runner: no adapter found')
    return { outcome: 'no_adapter', adapterName: job.adapter.name }
  }

  // ─── 4. Build FlightSearchInput ───────────────────────────────────────────
  const input: FlightSearchInput = {
    origin: job.route.originCode,
    destination: job.route.destinationCode,
    departureDate: toDateString(job.departureDateMin),
    returnDate: job.returnDateMin ? toDateString(job.returnDateMin) : undefined,
    cabinClass: job.cabinClass,
    passengers: {
      adults: job.adults,
      children: job.children,
      infants: job.infants,
    },
  }

  // ─── 5. Execute adapter ───────────────────────────────────────────────────
  try {
    const fares = await adapter.search(input)

    logger.info(
      { jobId: job.id, faresFound: fares.length, adapter: adapter.name },
      'job-runner: adapter search complete',
    )

    // ─── 6. Persist results ────────────────────────────────────────────────
    const summary = await persistFares(fares, job.routeId, job.id)

    // ─── 7. Mark COMPLETED ─────────────────────────────────────────────────
    await prisma.searchJob.update({
      where: { id: job.id },
      data: {
        status: 'COMPLETED',
        completedAt: new Date(),
        resultsFound: fares.length,
      },
    })

    logger.info(
      { jobId: job.id, faresFound: fares.length, upserted: summary.upserted, errors: summary.errors },
      'job-runner: job completed',
    )

    return {
      outcome: 'completed',
      jobId: job.id,
      faresFound: fares.length,
      upserted: summary.upserted,
    }
  } catch (err) {
    const errorMessage = buildErrorMessage(err)
    await markFailed(job.id, errorMessage)

    logger.error({ jobId: job.id, err }, 'job-runner: job failed')

    return { outcome: 'failed', jobId: job.id, error: errorMessage }
  }
}

/**
 * Pick the next batch of PENDING jobs from the DB, ordered by priority desc.
 * Returns job IDs only — `runJob` will do its own atomic claim per job.
 */
export async function pickPendingJobIds(limit = 10): Promise<string[]> {
  const jobs = await prisma.searchJob.findMany({
    where: { status: 'PENDING' },
    orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
    take: limit,
    select: { id: true },
  })
  return jobs.map((j) => j.id)
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function toDateString(date: Date): string {
  return date.toISOString().split('T')[0]!
}

async function markFailed(jobId: string, errorMessage: string): Promise<void> {
  try {
    await prisma.searchJob.update({
      where: { id: jobId },
      data: { status: 'FAILED', failedAt: new Date(), errorMessage },
    })
  } catch (err) {
    logger.error({ jobId, err }, 'job-runner: failed to mark job as FAILED')
  }
}

function buildErrorMessage(err: unknown): string {
  if (err instanceof AdapterError) {
    return `AdapterError(${err.code}): ${err.message}`
  }
  if (err instanceof Error) {
    return err.message
  }
  return String(err)
}
