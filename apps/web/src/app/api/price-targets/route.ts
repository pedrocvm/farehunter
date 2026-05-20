/**
 * GET  /api/price-targets  — list all price targets for the current user
 * POST /api/price-targets  — create a new price target
 *
 * ─── GET response (200) ───────────────────────────────────────────────────────
 * { data: PriceTarget[] }
 *
 * ─── POST body ────────────────────────────────────────────────────────────────
 * {
 *   origin:       string (IATA)  (required)
 *   destination:  string (IATA)  (required)
 *   targetPrice:  number         (required, positive)
 *   currency?:    string         (default "BRL")
 *   cabinClass?:  "Economy" | "Premium Economy" | "Business" | "First"
 *   watchlistId?: string         (optional link to watchlist)
 * }
 *
 * ─── POST response (201) ──────────────────────────────────────────────────────
 * { data: PriceTarget }
 *
 * Note on naming: the DB column is `max_price` (= the user's target/goal price).
 * The frontend type calls this field `targetPrice`. Same concept, different names.
 */

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@farehunter/db'
import {
  getDemoUserId,
  getPriceTargetsFromDb,
  CABIN_CLASS_DB,
  mapPriceTargetRow,
} from '@/lib/watchlist-db'

// ─── Validation ───────────────────────────────────────────────────────────────

const IATA = z.string().length(3).toUpperCase()
const CABIN_CLASSES = ['Economy', 'Premium Economy', 'Business', 'First'] as const

const createSchema = z.object({
  origin:      IATA,
  destination: IATA,
  targetPrice: z.coerce.number().positive('Preço alvo deve ser positivo'),
  currency:    z.string().min(1).max(3).toUpperCase().default('BRL'),
  cabinClass:  z.enum(CABIN_CLASSES).optional(),
  watchlistId: z.string().cuid().optional(),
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

    const data = await getPriceTargetsFromDb(userId)
    return NextResponse.json({ data })
  } catch (err) {
    console.error('[GET /api/price-targets]', err)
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

    const { origin, destination, targetPrice, currency, cabinClass, watchlistId } = parsed.data

    // Validate watchlistId belongs to this user if provided
    if (watchlistId) {
      const wl = await prisma.watchlist.findFirst({ where: { id: watchlistId, userId } })
      if (!wl) {
        return NextResponse.json(
          { error: { code: 'NOT_FOUND', message: `Watchlist "${watchlistId}" não encontrada.` } },
          { status: 404 },
        )
      }
    }

    const row = await prisma.priceTarget.create({
      data: {
        userId,
        originCode:      origin,
        destinationCode: destination,
        maxPrice:        targetPrice,   // DB field name; same semantic as targetPrice
        currency,
        ...(cabinClass   != null && { cabinClass: CABIN_CLASS_DB[cabinClass] }),
        ...(watchlistId  != null && { watchlistId }),
      },
    })

    return NextResponse.json({ data: mapPriceTargetRow(row) }, { status: 201 })
  } catch (err) {
    console.error('[POST /api/price-targets]', err)
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Erro inesperado.' } },
      { status: 500 },
    )
  }
}
