/**
 * GET /api/fares
 *
 * Legacy endpoint kept for backward compatibility (external scripts, bots).
 * New consumers should use GET /api/deals instead.
 *
 * Returns a flat array of Deal objects (no pagination wrapper) so that
 * existing callers don't break.
 */

import { NextResponse } from 'next/server'
import { getRoundTripDeals } from '@/lib/data'

export async function GET() {
  const deals = await getRoundTripDeals()
  return NextResponse.json(deals)
}
