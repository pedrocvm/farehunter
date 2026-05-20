/**
 * DELETE /api/price-targets/:id  — remove a price target
 *
 * Response (204): empty body on success
 * Response (404): { error: { code: "NOT_FOUND", message } }
 */

import { NextResponse } from 'next/server'
import { prisma } from '@farehunter/db'
import { getDemoUserId } from '@/lib/watchlist-db'

type RouteContext = { params: Promise<{ id: string }> }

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

    const existing = await prisma.priceTarget.findFirst({ where: { id, userId } })
    if (!existing) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: `Meta de preço "${id}" não encontrada.` } },
        { status: 404 },
      )
    }

    await prisma.priceTarget.delete({ where: { id } })
    return new NextResponse(null, { status: 204 })
  } catch (err) {
    console.error(`[DELETE /api/price-targets/${id}]`, err)
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Erro inesperado.' } },
      { status: 500 },
    )
  }
}
