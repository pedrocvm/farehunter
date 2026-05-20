/**
 * PATCH  /api/watchlists/:id  — update watchlist active status
 * DELETE /api/watchlists/:id  — delete a watchlist
 *
 * ─── PATCH body ───────────────────────────────────────────────────────────────
 * { status: "ACTIVE" | "INACTIVE" }
 *
 * ─── PATCH response (200) ─────────────────────────────────────────────────────
 * { data: Watchlist }
 *
 * ─── DELETE response (204) ────────────────────────────────────────────────────
 * (empty body)
 */

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@farehunter/db'
import { getDemoUserId, mapWatchlistRow } from '@/lib/watchlist-db'

type RouteContext = { params: Promise<{ id: string }> }

const patchSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE']),
})

// ─── PATCH ────────────────────────────────────────────────────────────────────

export async function PATCH(request: Request, { params }: RouteContext) {
  const { id } = await params

  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json(
      { error: { code: 'INVALID_REQUEST', message: 'Body deve ser JSON válido.' } },
      { status: 400 },
    )
  }

  const parsed = patchSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code:    'VALIDATION_ERROR',
          message: 'status deve ser "ACTIVE" ou "INACTIVE".',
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

    const existing = await prisma.watchlist.findFirst({ where: { id, userId } })
    if (!existing) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: `Watchlist "${id}" não encontrada.` } },
        { status: 404 },
      )
    }

    const updated = await prisma.watchlist.update({
      where: { id },
      data:  { isActive: parsed.data.status === 'ACTIVE' },
    })

    return NextResponse.json({ data: mapWatchlistRow(updated) })
  } catch (err) {
    console.error(`[PATCH /api/watchlists/${id}]`, err)
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Erro inesperado.' } },
      { status: 500 },
    )
  }
}

// ─── DELETE ───────────────────────────────────────────────────────────────────

export async function DELETE(_request: Request, { params }: RouteContext) {
  const { id } = await params

  if (!process.env['DATABASE_URL']) {
    return new NextResponse(null, { status: 204 })
  }

  try {
    const userId = await getDemoUserId()
    if (!userId) {
      return NextResponse.json(
        { error: { code: 'UNAUTHORIZED', message: 'Usuário demo não encontrado.' } },
        { status: 401 },
      )
    }

    const existing = await prisma.watchlist.findFirst({ where: { id, userId } })
    if (!existing) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: `Watchlist "${id}" não encontrada.` } },
        { status: 404 },
      )
    }

    await prisma.watchlist.delete({ where: { id } })
    return new NextResponse(null, { status: 204 })
  } catch (err) {
    console.error(`[DELETE /api/watchlists/${id}]`, err)
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Erro inesperado.' } },
      { status: 500 },
    )
  }
}
