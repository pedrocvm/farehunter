/**
 * GET /api/airports?q=<query>&limit=<n>
 *
 * Backend proxy for airport search. Keeps Travelpayouts calls server-side
 * and never exposes external URLs or tokens to the browser.
 *
 * ─── Query params ────────────────────────────────────────────────────────────
 * q       string  Search query (min 2 chars, max 50)
 * limit?  number  Max results (1–15, default 8)
 *
 * ─── Response (200) ─────────────────────────────────────────────────────────
 * { data: AirportOption[] }
 *
 * ─── Response (422) — invalid params ────────────────────────────────────────
 * { error: { code: "VALIDATION_ERROR", message: string } }
 *
 * ─── Response (503) — provider unreachable ───────────────────────────────────
 * { error: { code: "PROVIDER_UNAVAILABLE", message: string } }
 *
 * ─── Caching ────────────────────────────────────────────────────────────────
 * Results are served from an in-memory cache that survives for 24 hours,
 * so repeated searches cost no external bandwidth after the first load.
 * The response itself is marked no-store (search results are user-specific
 * and vary per query, so CDN caching makes no sense here).
 */

import { NextResponse } from 'next/server'
import { z }            from 'zod'
import { searchAirports } from '@/lib/airport-data'

const querySchema = z.object({
  q:     z.string().trim().min(2, 'O campo q deve ter pelo menos 2 caracteres.').max(50),
  limit: z.coerce.number().int().min(1).max(20).default(12),
})

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)

  const parsed = querySchema.safeParse({
    q:     searchParams.get('q') ?? '',
    limit: searchParams.get('limit') ?? '8',
  })

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code:    'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Parâmetros inválidos.',
        },
      },
      { status: 422 },
    )
  }

  try {
    const results = await searchAirports(parsed.data.q, parsed.data.limit)

    return NextResponse.json(
      { data: results },
      {
        headers: {
          // Fresh search data — don't cache at the CDN layer
          'Cache-Control': 'no-store',
        },
      },
    )
  } catch (err) {
    console.error('[GET /api/airports]', err)
    return NextResponse.json(
      {
        error: {
          code:    'PROVIDER_UNAVAILABLE',
          message: 'Serviço de aeroportos temporariamente indisponível.',
        },
      },
      { status: 503 },
    )
  }
}
