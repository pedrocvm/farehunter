/**
 * GET /api/deals
 *
 * Returns a paginated list of deals with optional filtering.
 *
 * Query parameters:
 *   origin       – IATA airport code (3 uppercase letters)  e.g. GRU
 *   destination  – IATA airport code (3 uppercase letters)  e.g. LIS
 *   maxPrice     – Maximum price (number, inclusive)         e.g. 2000
 *   status       – Fare status enum value                    e.g. ACTIVE
 *   minScore     – Minimum opportunityScore [0–100]          e.g. 70
 *   limit        – Page size [1–100], default 50
 *   offset       – Page offset, default 0
 *
 * Response (200):
 *   { data: Deal[], total: number, limit: number, offset: number }
 *
 * Response (400):
 *   { error: { code: "INVALID_PARAMS", message: string, details: object } }
 *
 * Response (500):
 *   { error: { code: "INTERNAL_ERROR", message: string } }
 */

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getDealsFromDb } from '@/lib/db-data'
import { MOCK_FARES } from '@/lib/data-mock'

// ─── Query param schema ───────────────────────────────────────────────────────

const FARE_STATUSES = [
  'ACTIVE', 'EXPIRED', 'UNVERIFIED', 'REVALIDATED',
  'POSSIBLE_ERROR', 'LOW_CONFIDENCE', 'NEEDS_REVIEW',
] as const

const querySchema = z.object({
  origin:      z.string().toUpperCase().length(3).optional(),
  destination: z.string().toUpperCase().length(3).optional(),
  maxPrice:    z.coerce.number().positive().optional(),
  status:      z.enum(FARE_STATUSES).optional(),
  minScore:    z.coerce.number().min(0).max(100).optional(),
  limit:       z.coerce.number().int().min(1).max(100).default(50),
  offset:      z.coerce.number().int().min(0).default(0),
})

// ─── Handler ──────────────────────────────────────────────────────────────────

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const raw = Object.fromEntries(searchParams.entries())

  // Validate query params
  const parsed = querySchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: 'INVALID_PARAMS',
          message: 'One or more query parameters are invalid.',
          details: parsed.error.flatten().fieldErrors,
        },
      },
      { status: 400 },
    )
  }

  const { origin, destination, maxPrice, status, minScore, limit, offset } = parsed.data

  // If DATABASE_URL is not configured, return filtered mock data
  if (!process.env['DATABASE_URL']) {
    const filtered = applyMockFilters(MOCK_FARES, { origin, destination, maxPrice, status, minScore })
    const page = filtered.slice(offset, offset + limit)
    return NextResponse.json({ data: page, total: filtered.length, limit, offset })
  }

  try {
    const result = await getDealsFromDb({ origin, destination, maxPrice, status, minScore, limit, offset })
    return NextResponse.json(result)
  } catch (err) {
    console.error('[GET /api/deals] database error', err)
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } },
      { status: 500 },
    )
  }
}

// ─── Mock filter helper ───────────────────────────────────────────────────────

import type { Deal, DealStatus } from '@/lib/types'

function applyMockFilters(
  deals: Deal[],
  filters: {
    origin?:      string
    destination?: string
    maxPrice?:    number
    status?:      DealStatus
    minScore?:    number
  },
): Deal[] {
  return deals.filter((d) => {
    if (filters.origin      && d.origin      !== filters.origin)      return false
    if (filters.destination && d.destination !== filters.destination) return false
    if (filters.maxPrice    != null && d.price > filters.maxPrice)    return false
    if (filters.status      && d.status      !== filters.status)      return false
    if (filters.minScore    != null && (d.opportunityScore ?? 0) < filters.minScore) return false
    return true
  })
}
