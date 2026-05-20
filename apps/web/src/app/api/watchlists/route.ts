/**
 * GET  /api/watchlists      — list all watchlists for the current user
 * POST /api/watchlists      — create a new watchlist
 *
 * ─── GET response (200) ───────────────────────────────────────────────────────
 * { data: Watchlist[] }
 *
 * ─── POST body ────────────────────────────────────────────────────────────────
 * {
 *   name:        string          (required)
 *   origin:      string (IATA)   (required)
 *   destination: string (IATA)   (required)
 *   maxPrice?:   number
 *   currency?:   string          (default "BRL")
 *   cabinClass?: "Economy" | "Premium Economy" | "Business" | "First"
 *   status?:     "ACTIVE" | "INACTIVE"  (default "ACTIVE")
 * }
 *
 * ─── POST response (201) ──────────────────────────────────────────────────────
 * { data: Watchlist }
 */

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@farehunter/db'
import {
  getDemoUserId,
  getWatchlistsFromDb,
  CABIN_CLASS_DB,
  mapWatchlistRow,
} from '@/lib/watchlist-db'

// ─── Validation schema ────────────────────────────────────────────────────────

const IATA = z.string().length(3).toUpperCase()
const CABIN_CLASSES = ['Economy', 'Premium Economy', 'Business', 'First'] as const

const createSchema = z.object({
  name:        z.string().min(1, 'Nome obrigatório').max(100),
  origin:      IATA,
  destination: IATA,
  maxPrice:    z.coerce.number().positive().optional(),
  currency:    z.string().min(1).max(3).toUpperCase().default('BRL'),
  cabinClass:  z.enum(CABIN_CLASSES).optional(),
  status:      z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
}).refine((d) => d.origin !== d.destination, {
  message: 'Origem e destino não podem ser iguais',
  path: ['destination'],
})

// ─── GET ──────────────────────────────────────────────────────────────────────

export async function GET() {
  if (!process.env['DATABASE_URL']) {
    return NextResponse.json({ data: [] })
  }

  try {
    const userId = await getDemoUserId()
    if (!userId) return NextResponse.json({ data: [] })

    const data = await getWatchlistsFromDb(userId)
    return NextResponse.json({ data })
  } catch (err) {
    console.error('[GET /api/watchlists]', err)
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Erro inesperado.' } },
      { status: 500 },
    )
  }
}

// ─── POST ─────────────────────────────────────────────────────────────────────

export async function POST(request: Request) {
  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json(
      { error: { code: 'INVALID_REQUEST', message: 'Body deve ser JSON válido.' } },
      { status: 400 },
    )
  }

  const parsed = createSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code:    'VALIDATION_ERROR',
          message: 'Campos inválidos.',
          fields:  parsed.error.flatten().fieldErrors,
        },
      },
      { status: 422 },
    )
  }

  if (!process.env['DATABASE_URL']) {
    return NextResponse.json(
      { error: { code: 'UNAVAILABLE', message: 'Banco de dados não configurado.' } },
      { status: 503 },
    )
  }

  try {
    const userId = await getDemoUserId()
    if (!userId) {
      return NextResponse.json(
        { error: { code: 'UNAUTHORIZED', message: 'Usuário demo não encontrado.' } },
        { status: 401 },
      )
    }

    const { name, origin, destination, maxPrice, currency, cabinClass, status } = parsed.data

    const row = await prisma.watchlist.create({
      data: {
        userId,
        name,
        originCode:      origin,
        destinationCode: destination,
        currency,
        isActive:        status === 'ACTIVE',
        ...(maxPrice   != null && { maxPrice                     }),
        ...(cabinClass != null && { cabinClass: CABIN_CLASS_DB[cabinClass] }),
      },
    })

    return NextResponse.json({ data: mapWatchlistRow(row) }, { status: 201 })
  } catch (err) {
    console.error('[POST /api/watchlists]', err)
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Erro inesperado.' } },
      { status: 500 },
    )
  }
}
