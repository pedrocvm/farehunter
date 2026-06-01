import type { Deal } from '@/lib/types'

const INACTIVE_STATUSES = new Set(['EXPIRED', 'STALE'])

export function pickBestDeal(deals: Deal[]): Deal | null {
  if (deals.length === 0) return null

  const pool = deals.filter((d) => !d.status || !INACTIVE_STATUSES.has(d.status))
  const candidates = pool.length > 0 ? pool : deals

  return [...candidates].sort((a, b) => {
    const scoreDiff = (b.opportunityScore ?? -1) - (a.opportunityScore ?? -1)
    if (scoreDiff !== 0) return scoreDiff
    return a.price - b.price
  })[0] ?? null
}

export function deriveKeyBenefit(deal: Deal): string {
  const score = deal.opportunityScore

  if (score != null && score >= 90) {
    return 'Score excepcional — uma das melhores oportunidades disponíveis agora.'
  }
  if (score != null && score >= 75) {
    return 'Alta oportunidade com score acima da média do radar.'
  }
  if (deal.stops === 0) {
    return 'Voo direto, sem escalas — ideal para viajar com praticidade.'
  }
  if (deal.tripType === 'ROUND_TRIP') {
    return 'Melhor combinação ida e volta entre as ofertas actuais.'
  }
  return 'Melhor relação custo-benefício entre as ofertas filtradas.'
}
