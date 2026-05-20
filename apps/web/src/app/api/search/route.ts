/**
 * POST /api/search
 *
 * Accepts a flight search request, validates it against the same Zod schemas
 * used by the frontend form, normalises the payload to the internal format,
 * and — when a database is available — persists a SearchJob with PENDING status.
 *
 * ─── Request body ─────────────────────────────────────────────────────────────
 *
 * Exact mode:
 *   { mode: "exact", origin, destination, departureDate, returnDate?, oneWay, cabinClass, passengers }
 *
 * Flexible mode:
 *   { mode: "flexible", origin, destination, dateRangeStart, dateRangeEnd, minDays, maxDays, cabinClass, passengers }
 *
 * Anywhere mode:
 *   { mode: "anywhere", origin, destination?, departureDate, returnDate?, oneWay, cabinClass, passengers }
 *
 * ─── Responses ────────────────────────────────────────────────────────────────
 *
 * 202 Accepted  — valid request; job created or queued in-memory
 *   { data: { id, mode, status, persisted, normalizedRequest } }
 *
 * 400 Bad Request — body is not JSON or 'mode' field is missing/invalid
 *   { error: { code: "INVALID_REQUEST", message } }
 *
 * 422 Unprocessable Entity — schema validation failed
 *   { error: { code: "VALIDATION_ERROR", message, fields: Record<string, string> } }
 *
 * 500 Internal Server Error — unexpected failure
 *   { error: { code: "INTERNAL_ERROR", message } }
 */

import { NextResponse } from 'next/server'
import { z } from 'zod'
import {
  exactSchema,
  flexibleSchema,
  anywhereSchema,
} from '@/lib/search-schema'
import { normalizeSearch, serializeNormalized } from '@/lib/search-normalizer'

// ─── Constants ────────────────────────────────────────────────────────────────

const VALID_MODES = ['exact', 'flexible', 'anywhere'] as const
type SearchMode = typeof VALID_MODES[number]

// Minimal schema to extract and validate `mode` before full dispatch.
const modeSchema = z.object({
  mode: z.enum(VALID_MODES, {
    errorMap: () => ({
      message: `mode must be one of: ${VALID_MODES.join(', ')}`,
    }),
  }),
})

// ─── Handler ──────────────────────────────────────────────────────────────────

export async function POST(request: Request) {
  // 1. Parse JSON body
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { error: { code: 'INVALID_REQUEST', message: 'Request body must be valid JSON.' } },
      { status: 400 },
    )
  }

  // 2. Extract and validate mode
  const modeResult = modeSchema.safeParse(body)
  if (!modeResult.success) {
    return NextResponse.json(
      {
        error: {
          code: 'INVALID_REQUEST',
          message: 'Request body must include a valid "mode" field.',
          details: modeResult.error.flatten().fieldErrors,
        },
      },
      { status: 400 },
    )
  }

  const { mode } = modeResult.data as { mode: SearchMode }

  // 3. Full schema validation based on mode
  const schema = mode === 'exact' ? exactSchema
    : mode === 'flexible'        ? flexibleSchema
    :                              anywhereSchema

  const parsed = schema.safeParse(body)

  if (!parsed.success) {
    // Collect first error per field (same format as the frontend's validateSearch)
    const fields: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[issue.path.length - 1] ?? '_')
      if (!fields[key]) fields[key] = issue.message
    }

    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Search request contains invalid fields.',
          fields,
        },
      },
      { status: 422 },
    )
  }

  // 4. Normalize validated payload → canonical internal format
  const normalized = normalizeSearch(parsed.data)

  // 5. Persist to database when available
  const persistResult = await tryPersistJob(normalized)

  // 6. Return 202 Accepted
  return NextResponse.json(
    {
      data: {
        id:                persistResult.id,
        mode:              normalized.mode,
        status:            persistResult.persisted ? 'PENDING' : 'QUEUED',
        persisted:         persistResult.persisted,
        normalizedRequest: serializeNormalized(normalized),
      },
    },
    { status: 202 },
  )
}

// ─── Persistence helper ───────────────────────────────────────────────────────

type PersistResult = { id: string; persisted: boolean }

async function tryPersistJob(
  normalized: ReturnType<typeof normalizeSearch>,
): Promise<PersistResult> {
  const tempId = crypto.randomUUID()

  // Skip if no database is configured
  if (!process.env['DATABASE_URL']) {
    return { id: tempId, persisted: false }
  }

  // Skip if anywhere mode with no destination (can't map to a Route row)
  if (normalized.mode === 'anywhere' && !normalized.destination) {
    return { id: tempId, persisted: false }
  }

  try {
    const { prisma } = await import('@farehunter/db')

    const origin      = normalized.origin
    const destination = normalized.destination!  // guaranteed above

    // Find the route — only persist for routes that already exist in the DB.
    // Unknown routes won't have airport records, so we skip rather than fail.
    const route = await prisma.route.findFirst({
      where: { originCode: origin, destinationCode: destination },
    })

    if (!route) return { id: tempId, persisted: false }

    // Use the mock adapter (always available after seeding)
    const adapter = await prisma.sourceAdapter.findFirst({
      where: { status: 'MOCK' },
    })

    if (!adapter) return { id: tempId, persisted: false }

    const job = await prisma.searchJob.create({
      data: {
        routeId:         route.id,
        adapterId:       adapter.id,
        cabinClass:      normalized.cabinClass,
        tripType:        normalized.tripType,
        departureDateMin: normalized.departureDateMin,
        departureDateMax: normalized.departureDateMax,
        ...(normalized.returnDateMin && { returnDateMin: normalized.returnDateMin }),
        ...(normalized.returnDateMax && { returnDateMax: normalized.returnDateMax }),
        adults:           normalized.adults,
        status:           'PENDING',
      },
    })

    return { id: job.id, persisted: true }
  } catch (err) {
    // DB error is non-fatal — the search is still valid, just not persisted.
    console.error('[POST /api/search] persistence failed', err)
    return { id: tempId, persisted: false }
  }
}
