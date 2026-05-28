'use client'

import { useState, useMemo, useCallback } from 'react'
import { DealCard } from '@/components/deal-card'
import { useCurrency } from '@/contexts/currency-context'
import { convertAmount } from '@/lib/currency'
import { cn } from '@/lib/utils'
import type { Deal } from '@/lib/types'

// ─── Sorting ──────────────────────────────────────────────────────────────────

type SortKey = 'price_asc' | 'price_desc' | 'score_desc' | 'date_asc'

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'price_asc',  label: 'Preço: menor primeiro' },
  { value: 'price_desc', label: 'Preço: maior primeiro' },
  { value: 'score_desc', label: 'Melhor oportunidade'   },
  { value: 'date_asc',   label: 'Data: mais próxima'    },
]

function makeSortCmp(key: SortKey): (a: Deal, b: Deal) => number {
  switch (key) {
    case 'price_asc':  return (a, b) => a.price - b.price
    case 'price_desc': return (a, b) => b.price - a.price
    case 'score_desc': return (a, b) => (b.opportunityScore ?? -1) - (a.opportunityScore ?? -1)
    case 'date_asc':   return (a, b) => new Date(a.departureAt).getTime() - new Date(b.departureAt).getTime()
    default:           return () => 0
  }
}

// ─── Estilos partilhados ──────────────────────────────────────────────────────

const fieldCls =
  'rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

// ─── Componente principal ─────────────────────────────────────────────────────

interface SearchResultsClientProps {
  deals: Deal[]
}

export function SearchResultsClient({ deals }: SearchResultsClientProps) {
  const { currency, rates } = useCurrency()
  const [sortKey, setSortKey]         = useState<SortKey>('price_asc')
  const [priceTarget, setPriceTarget] = useState('')

  const sorted = useMemo(
    () => [...deals].sort(makeSortCmp(sortKey)),
    [deals, sortKey],
  )

  const targetValue = priceTarget ? Number(priceTarget) : null

  const isHighlighted = useCallback(
    (deal: Deal): boolean => {
      if (targetValue == null || targetValue <= 0 || !rates) return false
      const converted = convertAmount(deal.price, deal.currency, currency, rates)
      return converted <= targetValue
    },
    [targetValue, rates, currency],
  )

  const highlightedCount = useMemo(
    () => (targetValue ? sorted.filter(isHighlighted).length : 0),
    [sorted, isHighlighted, targetValue],
  )

  return (
    <div className="space-y-4">
      {/* Toolbar: contador + ordenação + meta de preço */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">

        {/* Contagem + badge de meta */}
        <div className="flex items-center gap-3">
          <p className="text-sm text-muted-foreground">
            {sorted.length === 0
              ? 'Nenhuma oferta encontrada.'
              : sorted.length === 1
              ? '1 oferta encontrada.'
              : `${sorted.length} ofertas encontradas.`}
          </p>
          {highlightedCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
              🎯 {highlightedCount} abaixo da meta
            </span>
          )}
        </div>

        {/* Meta de preço + ordenação */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <label className="whitespace-nowrap text-xs text-muted-foreground">
              Meta ({currency}):
            </label>
            <input
              type="number"
              min={0}
              step={50}
              placeholder="Destacar abaixo de…"
              value={priceTarget}
              onChange={(e) => setPriceTarget(e.target.value)}
              className={cn(
                fieldCls,
                'w-40 placeholder:text-xs',
                priceTarget && 'border-emerald-400 ring-1 ring-emerald-200',
              )}
              title="Ofertas abaixo deste valor serão destacadas em verde"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <label className="whitespace-nowrap text-xs text-muted-foreground">Ordenar:</label>
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className={cn(fieldCls, 'pr-8')}
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Grid de deals */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sorted.map((deal) => (
          <DealCard
            key={deal.id}
            deal={deal}
            highlighted={isHighlighted(deal)}
          />
        ))}
      </div>
    </div>
  )
}
