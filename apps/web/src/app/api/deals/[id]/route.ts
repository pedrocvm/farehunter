/**
 * GET /api/deals/:id
 *
 * Returns the full deal payload for a single fare by its ID.
 *
 * Path parameters:
 *   id  – cuid (production) or "mock-N" (no-DB fallback)
 *
 * Response (200):
 *   { data: Deal }
 *
 * Response (400):
 *   { error: { code: "INVALID_ID", message: string } }
 *
 * Response (404):
 *   { error: { code: "NOT_FOUND", message: string } }
 *
 * Response (500):
 *   { error: { code: "INTERNAL_ERROR", message: string } }
 */

import { NextResponse } from 'next/server'
import { getDealFromDb } from '@/lib/db-data'
import { MOCK_FARES } from '@/lib/data-mock'

type RouteContext = { params: Promise<{ id: string }> }

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params

  // Basic sanity check — cuid() strings are ~25 chars; "mock-N" are short.
  if (!id || id.trim() === '') {
    return NextResponse.json(
      { error: { code: 'INVALID_ID', message: 'Deal ID must not be empty.' } },
      { status: 400 },
    )
  }

  // No-DB fallback
  if (!process.env['DATABASE_URL']) {
    const deal = MOCK_FARES.find((d) => d.id === id) ?? null
    if (!deal) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: `No deal found with id "${id}".` } },
        { status: 404 },
      )
    }
    return NextResponse.json({ data: deal })
  }

  try {
    const deal = await getDealFromDb(id)

    if (!deal) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: `No deal found with id "${id}".` } },
        { status: 404 },
      )
    }

    return NextResponse.json({ data: deal })
  } catch (err) {
    console.error(`[GET /api/deals/${id}] database error`, err)
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } },
      { status: 500 },
    )
  }
}
