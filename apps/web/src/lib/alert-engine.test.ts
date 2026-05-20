import { describe, it, expect } from 'vitest'
import {
  matchWatchlist,
  matchPriceTarget,
  computeUrgency,
  computeGeneralUrgency,
  buildCaveats,
  buildDedupeHash,
  buildAlertPayload,
  buildGeneralPayload,
  evaluateDeal,
} from './alert-engine'
import type { Deal } from '@/lib/types'
import type { Watchlist } from '@/lib/watchlist-data'
import type { PriceTarget } from '@/lib/price-target-data'

// ─── Fixtures ────────────────────────────────────────────────────────────────

const BASE_DEAL: Deal = {
  id:          'deal-1',
  origin:      'GRU',
  destination: 'LIS',
  airline:     'TAP',
  price:       1800,
  currency:    'BRL',
  departureAt: '2026-09-01T10:00:00Z',
  returnAt:    '2026-09-15T18:00:00Z',
  stops:       0,
  duration:    660,
  cabinClass:  'Economy',
  baggage:     '23 kg',
  status:      'ACTIVE',
  opportunityScore: 85,
  confidenceScore:  88,
  personalFitScore: 80,
}

const ACTIVE_WATCHLIST: Watchlist = {
  id:          'wl-1',
  name:        'Lisboa no inverno',
  origin:      'GRU',
  destination: 'LIS',
  maxPrice:    2000,
  currency:    'BRL',
  cabinClass:  'Economy',
  status:      'ACTIVE',
  createdAt:   '2026-01-01T00:00:00Z',
}

const PRICE_TARGET: PriceTarget = {
  id:          'pt-1',
  origin:      'GRU',
  destination: 'LIS',
  targetPrice: 2000,
  currency:    'BRL',
  cabinClass:  'Economy',
  createdAt:   '2026-01-01T00:00:00Z',
}

// ─── matchWatchlist ───────────────────────────────────────────────────────────

describe('matchWatchlist', () => {
  it('returns a match when all criteria are met', () => {
    const result = matchWatchlist(BASE_DEAL, ACTIVE_WATCHLIST)
    expect(result).not.toBeNull()
    expect(result?.type).toBe('watchlist')
  })

  it('includes negative savings when deal is below maxPrice', () => {
    const result = matchWatchlist(BASE_DEAL, ACTIVE_WATCHLIST)
    expect(result?.savings).toBe(1800 - 2000)          // -200
    expect(result?.savingsPct).toBeCloseTo(-10, 1)     // -10%
  })

  it('returns null for INACTIVE watchlist', () => {
    const wl = { ...ACTIVE_WATCHLIST, status: 'INACTIVE' as const }
    expect(matchWatchlist(BASE_DEAL, wl)).toBeNull()
  })

  it('returns null when deal is EXPIRED', () => {
    const deal = { ...BASE_DEAL, status: 'EXPIRED' as const }
    expect(matchWatchlist(deal, ACTIVE_WATCHLIST)).toBeNull()
  })

  it('returns null when origin does not match', () => {
    const wl = { ...ACTIVE_WATCHLIST, origin: 'CGH' }
    expect(matchWatchlist(BASE_DEAL, wl)).toBeNull()
  })

  it('returns null when destination does not match', () => {
    const wl = { ...ACTIVE_WATCHLIST, destination: 'CDG' }
    expect(matchWatchlist(BASE_DEAL, wl)).toBeNull()
  })

  it('returns null when deal price exceeds maxPrice (same currency)', () => {
    const wl = { ...ACTIVE_WATCHLIST, maxPrice: 1500 }
    expect(matchWatchlist(BASE_DEAL, wl)).toBeNull()
  })

  it('returns null when cabin class does not match', () => {
    const wl = { ...ACTIVE_WATCHLIST, cabinClass: 'Business' }
    expect(matchWatchlist(BASE_DEAL, wl)).toBeNull()
  })

  it('matches even when deal price is above maxPrice if currencies differ', () => {
    // EUR watchlist ceiling, BRL deal — cannot compare → still match
    const wl = { ...ACTIVE_WATCHLIST, currency: 'EUR', maxPrice: 500 }
    const result = matchWatchlist(BASE_DEAL, wl)
    expect(result).not.toBeNull()
    expect(result?.savings).toBeUndefined()
  })

  it('matches when watchlist has no origin set (any origin)', () => {
    const wl = { ...ACTIVE_WATCHLIST, origin: '' }
    expect(matchWatchlist(BASE_DEAL, wl)).not.toBeNull()
  })

  it('matches when watchlist has no destination set (any destination)', () => {
    const wl = { ...ACTIVE_WATCHLIST, destination: '' }
    expect(matchWatchlist(BASE_DEAL, wl)).not.toBeNull()
  })

  it('matches when watchlist has no maxPrice', () => {
    const wl: Watchlist = { ...ACTIVE_WATCHLIST, maxPrice: undefined }
    const result = matchWatchlist(BASE_DEAL, wl)
    expect(result).not.toBeNull()
    expect(result?.savings).toBeUndefined()
  })
})

// ─── matchPriceTarget ─────────────────────────────────────────────────────────

describe('matchPriceTarget', () => {
  it('returns a match when deal is at or below targetPrice', () => {
    const result = matchPriceTarget(BASE_DEAL, PRICE_TARGET)
    expect(result).not.toBeNull()
    expect(result?.type).toBe('price_target')
  })

  it('computes savings correctly (negative = below target)', () => {
    const result = matchPriceTarget(BASE_DEAL, PRICE_TARGET)
    expect(result?.savings).toBe(1800 - 2000)       // -200
    expect(result?.savingsPct).toBeCloseTo(-10, 1)  // -10%
  })

  it('returns null when deal price exceeds targetPrice', () => {
    const pt = { ...PRICE_TARGET, targetPrice: 1500 }
    expect(matchPriceTarget(BASE_DEAL, pt)).toBeNull()
  })

  it('returns null when deal is EXPIRED', () => {
    const deal = { ...BASE_DEAL, status: 'EXPIRED' as const }
    expect(matchPriceTarget(deal, PRICE_TARGET)).toBeNull()
  })

  it('returns null when origin does not match', () => {
    const pt = { ...PRICE_TARGET, origin: 'CGH' }
    expect(matchPriceTarget(BASE_DEAL, pt)).toBeNull()
  })

  it('returns null when destination does not match', () => {
    const pt = { ...PRICE_TARGET, destination: 'CDG' }
    expect(matchPriceTarget(BASE_DEAL, pt)).toBeNull()
  })

  it('returns null when cabin class does not match', () => {
    const pt = { ...PRICE_TARGET, cabinClass: 'Business' }
    expect(matchPriceTarget(BASE_DEAL, pt)).toBeNull()
  })

  it('matches regardless of price when currencies differ', () => {
    const pt = { ...PRICE_TARGET, currency: 'EUR', targetPrice: 500 }
    expect(matchPriceTarget(BASE_DEAL, pt)).not.toBeNull()
  })
})

// ─── computeUrgency ──────────────────────────────────────────────────────────

describe('computeUrgency', () => {
  it('returns CRITICAL when score >= 90', () => {
    const deal = { ...BASE_DEAL, opportunityScore: 92 }
    const match = matchWatchlist(deal, ACTIVE_WATCHLIST)!
    expect(computeUrgency(deal, match)).toBe('CRITICAL')
  })

  it('returns CRITICAL when savings >= 20%', () => {
    const deal = { ...BASE_DEAL, price: 1500, opportunityScore: 50 }
    const wl   = { ...ACTIVE_WATCHLIST, maxPrice: 2000 }   // -25% savings
    const match = matchWatchlist(deal, wl)!
    expect(computeUrgency(deal, match)).toBe('CRITICAL')
  })

  it('returns HIGH when score >= 75', () => {
    const deal = { ...BASE_DEAL, opportunityScore: 80 }
    const match = matchWatchlist(deal, ACTIVE_WATCHLIST)!
    expect(computeUrgency(deal, match)).toBe('HIGH')
  })

  it('returns MEDIUM when score >= 60', () => {
    const deal = { ...BASE_DEAL, opportunityScore: 65 }
    const pt   = { ...PRICE_TARGET, targetPrice: 1900 }
    const match = matchPriceTarget(deal, pt)!
    expect(computeUrgency(deal, match)).toBe('MEDIUM')
  })

  it('returns MEDIUM for any price_target match with low score', () => {
    const deal = { ...BASE_DEAL, opportunityScore: 40, price: 1800 }
    const pt   = { ...PRICE_TARGET, targetPrice: 1850 }
    const match = matchPriceTarget(deal, pt)!
    expect(computeUrgency(deal, match)).toBe('MEDIUM')
  })

  it('returns LOW for borderline match with low score', () => {
    const deal = { ...BASE_DEAL, opportunityScore: 40 }
    const wl   = { ...ACTIVE_WATCHLIST, maxPrice: 1850 }   // only -2.7% savings
    const match = matchWatchlist(deal, wl)!
    expect(computeUrgency(deal, match)).toBe('LOW')
  })
})

// ─── computeGeneralUrgency ───────────────────────────────────────────────────

describe('computeGeneralUrgency', () => {
  it('returns CRITICAL for score 90+', () => {
    expect(computeGeneralUrgency({ ...BASE_DEAL, opportunityScore: 91 })).toBe('CRITICAL')
  })
  it('returns HIGH for score 75–89', () => {
    expect(computeGeneralUrgency({ ...BASE_DEAL, opportunityScore: 80 })).toBe('HIGH')
  })
  it('returns MEDIUM for score 60–74', () => {
    expect(computeGeneralUrgency({ ...BASE_DEAL, opportunityScore: 65 })).toBe('MEDIUM')
  })
  it('returns LOW for score < 60', () => {
    expect(computeGeneralUrgency({ ...BASE_DEAL, opportunityScore: 40 })).toBe('LOW')
  })
  it('handles missing score (defaults to 0 → LOW)', () => {
    const deal = { ...BASE_DEAL, opportunityScore: undefined }
    expect(computeGeneralUrgency(deal)).toBe('LOW')
  })
})

// ─── buildCaveats ─────────────────────────────────────────────────────────────

describe('buildCaveats', () => {
  it('returns empty array for clean deal', () => {
    expect(buildCaveats(BASE_DEAL)).toHaveLength(0)
  })

  it('warns about LOW_CONFIDENCE status', () => {
    const deal = { ...BASE_DEAL, status: 'LOW_CONFIDENCE' as const }
    expect(buildCaveats(deal)).toContain('Disponibilidade incerta — verifique antes de comprar')
  })

  it('warns about UNVERIFIED status', () => {
    const deal = { ...BASE_DEAL, status: 'UNVERIFIED' as const }
    expect(buildCaveats(deal)).toContain('Preço ainda não verificado pela equipa')
  })

  it('warns about NEEDS_REVIEW status', () => {
    const deal = { ...BASE_DEAL, status: 'NEEDS_REVIEW' as const }
    expect(buildCaveats(deal)).toContain('Requer revisão antes de comprar')
  })

  it('warns about POSSIBLE_ERROR status', () => {
    const deal = { ...BASE_DEAL, status: 'POSSIBLE_ERROR' as const }
    expect(buildCaveats(deal)).toContain('Possível erro de preço — alta chance de cancelamento')
  })

  it('warns about missing baggage', () => {
    const deal = { ...BASE_DEAL, baggage: undefined }
    expect(buildCaveats(deal)).toContain('Bagagem não incluída')
  })

  it('warns about multiple stops', () => {
    const deal = { ...BASE_DEAL, stops: 2 }
    expect(buildCaveats(deal)).toContain('2 escalas')
  })

  it('warns about low confidence score', () => {
    const deal = { ...BASE_DEAL, confidenceScore: 55 }
    expect(buildCaveats(deal)).toContain('Confiança baixa nesta tarifa')
  })

  it('accumulates multiple caveats', () => {
    const deal = { ...BASE_DEAL, status: 'UNVERIFIED' as const, baggage: undefined, stops: 2 }
    expect(buildCaveats(deal)).toHaveLength(3)
  })
})

// ─── buildDedupeHash ─────────────────────────────────────────────────────────

describe('buildDedupeHash', () => {
  it('returns a 32-character hex string', () => {
    const hash = buildDedupeHash('user-1', 'deal-1', 'wl-1')
    expect(hash).toMatch(/^[0-9a-f]{32}$/)
  })

  it('is deterministic — same inputs produce same hash', () => {
    const h1 = buildDedupeHash('user-1', 'deal-1', 'wl-1')
    const h2 = buildDedupeHash('user-1', 'deal-1', 'wl-1')
    expect(h1).toBe(h2)
  })

  it('differs for different users', () => {
    const h1 = buildDedupeHash('user-1', 'deal-1', 'wl-1')
    const h2 = buildDedupeHash('user-2', 'deal-1', 'wl-1')
    expect(h1).not.toBe(h2)
  })

  it('differs for different deals', () => {
    const h1 = buildDedupeHash('user-1', 'deal-1', 'wl-1')
    const h2 = buildDedupeHash('user-1', 'deal-2', 'wl-1')
    expect(h1).not.toBe(h2)
  })

  it('differs for different trigger IDs', () => {
    const h1 = buildDedupeHash('user-1', 'deal-1', 'wl-1')
    const h2 = buildDedupeHash('user-1', 'deal-1', 'pt-1')
    expect(h1).not.toBe(h2)
  })
})

// ─── buildAlertPayload ────────────────────────────────────────────────────────

describe('buildAlertPayload', () => {
  it('builds a WATCHLIST_MATCH payload', () => {
    const match = matchWatchlist(BASE_DEAL, ACTIVE_WATCHLIST)!
    const payload = buildAlertPayload('user-1', BASE_DEAL, match)

    expect(payload.reason).toBe('WATCHLIST_MATCH')
    expect(payload.matchedWatchlistId).toBe(ACTIVE_WATCHLIST.id)
    expect(payload.matchedPriceTargetId).toBeUndefined()
    expect(payload.savings).toBe(-200)
    expect(payload.deal).toBe(BASE_DEAL)
    expect(typeof payload.dedupeHash).toBe('string')
    expect(typeof payload.generatedAt).toBe('string')
  })

  it('builds a PRICE_TARGET_REACHED payload', () => {
    const match = matchPriceTarget(BASE_DEAL, PRICE_TARGET)!
    const payload = buildAlertPayload('user-1', BASE_DEAL, match)

    expect(payload.reason).toBe('PRICE_TARGET_REACHED')
    expect(payload.matchedPriceTargetId).toBe(PRICE_TARGET.id)
    expect(payload.matchedWatchlistId).toBeUndefined()
    expect(payload.targetPrice).toBe(PRICE_TARGET.targetPrice)
    expect(payload.savings).toBe(-200)
    expect(payload.caveats).toBeInstanceOf(Array)
  })

  it('includes caveats for an unverified deal', () => {
    const deal  = { ...BASE_DEAL, status: 'UNVERIFIED' as const }
    const match = matchWatchlist(deal, ACTIVE_WATCHLIST)!
    const payload = buildAlertPayload('user-1', deal, match)
    expect(payload.caveats.length).toBeGreaterThan(0)
  })

  it('dedupeHash is consistent with buildDedupeHash', () => {
    const match   = matchWatchlist(BASE_DEAL, ACTIVE_WATCHLIST)!
    const payload = buildAlertPayload('user-1', BASE_DEAL, match)
    const expected = buildDedupeHash('user-1', BASE_DEAL.id, ACTIVE_WATCHLIST.id)
    expect(payload.dedupeHash).toBe(expected)
  })
})

// ─── buildGeneralPayload ──────────────────────────────────────────────────────

describe('buildGeneralPayload', () => {
  it('uses SCORE_HIGH as reason', () => {
    const payload = buildGeneralPayload('user-1', BASE_DEAL)
    expect(payload.reason).toBe('SCORE_HIGH')
  })

  it('has no matchedWatchlistId or matchedPriceTargetId', () => {
    const payload = buildGeneralPayload('user-1', BASE_DEAL)
    expect(payload.matchedWatchlistId).toBeUndefined()
    expect(payload.matchedPriceTargetId).toBeUndefined()
  })

  it('uses "general" trigger for dedupeHash', () => {
    const payload  = buildGeneralPayload('user-1', BASE_DEAL)
    const expected = buildDedupeHash('user-1', BASE_DEAL.id, 'general')
    expect(payload.dedupeHash).toBe(expected)
  })
})

// ─── evaluateDeal ─────────────────────────────────────────────────────────────

describe('evaluateDeal', () => {
  it('returns null when deal matches nothing', () => {
    const deal = { ...BASE_DEAL, origin: 'CGH', destination: 'REC' }
    expect(evaluateDeal('user-1', deal, [ACTIVE_WATCHLIST], [PRICE_TARGET])).toBeNull()
  })

  it('prefers price_target over watchlist match', () => {
    const payload = evaluateDeal('user-1', BASE_DEAL, [ACTIVE_WATCHLIST], [PRICE_TARGET])
    expect(payload?.reason).toBe('PRICE_TARGET_REACHED')
  })

  it('falls back to watchlist when no price target matches', () => {
    const pt = { ...PRICE_TARGET, destination: 'CDG' }  // different route
    const payload = evaluateDeal('user-1', BASE_DEAL, [ACTIVE_WATCHLIST], [pt])
    expect(payload?.reason).toBe('WATCHLIST_MATCH')
  })

  it('returns null when deal is EXPIRED', () => {
    const deal = { ...BASE_DEAL, status: 'EXPIRED' as const }
    expect(evaluateDeal('user-1', deal, [ACTIVE_WATCHLIST], [PRICE_TARGET])).toBeNull()
  })

  it('returns null with empty criteria lists', () => {
    expect(evaluateDeal('user-1', BASE_DEAL, [], [])).toBeNull()
  })
})
