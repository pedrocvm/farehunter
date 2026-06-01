'use client'

import type { Deal } from '@/lib/types'
import { deriveKeyBenefit } from '@/lib/pick-best-deal'
import { DealCard } from '@/components/deal-card'

type BestDealHighlightProps = {
  deal: Deal
  onDealClick?: (e: React.MouseEvent) => void
}

export function BestDealHighlight({ deal, onDealClick }: BestDealHighlightProps) {
  const benefit = deriveKeyBenefit(deal)
  const routeLabel = `${deal.originCity ?? deal.origin} → ${deal.destinationCity ?? deal.destination}`

  return (
    <section
      aria-labelledby="best-deal-heading"
      className="overflow-hidden rounded-xl border-2 border-amber-300/80 bg-gradient-to-br from-amber-50 via-orange-50 to-amber-100/60 p-4 shadow-sm sm:p-6 dark:border-amber-700/60 dark:from-amber-950/40 dark:via-orange-950/30 dark:to-amber-900/20"
    >
      <div className="mb-4 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full bg-amber-500 px-3 py-1 text-xs font-bold uppercase tracking-wide text-white"
            aria-hidden="true"
          >
            🏆 Melhor oportunidade
          </span>
          {deal.opportunityScore != null && (
            <span className="text-xs font-medium text-amber-800 dark:text-amber-300">
              Score {deal.opportunityScore}
            </span>
          )}
        </div>
        <h2 id="best-deal-heading" className="text-lg font-semibold tracking-tight sm:text-xl">
          {routeLabel}
        </h2>
        <p className="max-w-2xl text-sm text-amber-900/80 dark:text-amber-200/80">{benefit}</p>
      </div>

      <div className="mx-auto w-full max-w-md sm:max-w-lg lg:max-w-xl">
        <DealCard deal={deal} onClick={onDealClick} />
      </div>
    </section>
  )
}
