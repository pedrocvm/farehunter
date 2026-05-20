'use client'

import { useState, useMemo } from 'react'
import type { Deal, DealStatus } from '@/lib/types'
import { DealCard } from '@/components/deal-card'
import { DealModal } from '@/components/deal-modal'
import { statusLabel } from '@/components/deal-status-badge'
import { cn } from '@/lib/utils'
import { useUrlState } from '@/hooks/use-url-state'

// Todos os status possiveis — usados para popular o select de filtro
const ALL_STATUSES: DealStatus[] = [
  'ACTIVE',
  'EXPIRED',
  'UNVERIFIED',
  'REVALIDATED',
  'POSSIBLE_ERROR',
  'LOW_CONFIDENCE',
  'NEEDS_REVIEW',
]

type Filters = {
  origin: string
  destination: string
  cabinClass: string
  status: string
  maxPrice: string
  minScore: string
}

const EMPTY_FILTERS: Filters = {
  origin: '',
  destination: '',
  cabinClass: '',
  status: '',
  maxPrice: '',
  minScore: '',
}

function unique<T>(arr: T[]): T[] {
  return [...new Set(arr)]
}

// Componente de label + campo do filtro
function FilterField({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

const selectCls =
  'rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

const inputCls = selectCls

export function DashboardClient({ deals }: { deals: Deal[] }) {
  // Filtros sincronizados com a URL — reload preserva o estado, botão voltar restaura filtros.
  const [filters, setFilters] = useUrlState<Filters>(EMPTY_FILTERS)
  // null = modal fechado; Deal = modal aberto com os dados da oferta selecionada
  const [selectedDeal, setSelectedDeal] = useState<Deal | null>(null)
  // Painel de filtros: fechado por padrão no mobile, aberto no desktop via CSS
  const [filtersExpanded, setFiltersExpanded] = useState(false)

  // Opcoes dinamicas derivadas dos dados reais
  const origins = useMemo(() => unique(deals.map((d) => d.origin)).sort(), [deals])
  const destinations = useMemo(
    () => unique(deals.map((d) => d.destination)).sort(),
    [deals],
  )
  const cabinClasses = useMemo(
    () => unique(deals.map((d) => d.cabinClass).filter(Boolean) as string[]).sort(),
    [deals],
  )

  // Aplicacao dos filtros
  const filtered = useMemo(() => {
    const maxPrice = filters.maxPrice ? Number(filters.maxPrice) : Infinity
    const minScore = filters.minScore ? Number(filters.minScore) : 0

    return deals.filter((d) => {
      if (filters.origin && d.origin !== filters.origin) return false
      if (filters.destination && d.destination !== filters.destination) return false
      if (filters.cabinClass && d.cabinClass !== filters.cabinClass) return false
      if (filters.status && d.status !== filters.status) return false
      if (d.price > maxPrice) return false
      // Score minimo: considera opportunityScore; sem score passa pelo filtro
      if (
        filters.minScore &&
        d.opportunityScore != null &&
        d.opportunityScore < minScore
      )
        return false
      return true
    })
  }, [deals, filters])

  function set(field: keyof Filters, value: string) {
    setFilters({ [field]: value } as Partial<Filters>)
  }

  const isFiltered = Object.values(filters).some(Boolean)

  return (
    <section className="space-y-6">
      {/* Painel de filtros */}
      <div className="rounded-lg border border-border bg-card shadow-sm">
        {/* Cabeçalho — clicável no mobile para expandir/colapsar */}
        <div className="flex items-center justify-between p-4">
          <button
            type="button"
            onClick={() => setFiltersExpanded((v) => !v)}
            className="flex items-center gap-2 md:cursor-default"
            aria-expanded={filtersExpanded}
            aria-controls="filter-panel"
          >
            <span className="text-sm font-semibold">Filtros</span>
            {isFiltered && (
              <span className="rounded-full bg-primary px-1.5 py-0.5 text-xs font-semibold text-primary-foreground">
                {Object.values(filters).filter(Boolean).length}
              </span>
            )}
            {/* Seta: visível só no mobile */}
            <svg
              className={cn('h-4 w-4 text-muted-foreground transition-transform md:hidden', filtersExpanded && 'rotate-180')}
              viewBox="0 0 16 16" fill="none" aria-hidden="true"
            >
              <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>

          {isFiltered && (
            <button
              type="button"
              onClick={() => setFilters(EMPTY_FILTERS)}
              className="text-xs text-muted-foreground underline-offset-2 hover:underline"
            >
              Limpar filtros
            </button>
          )}
        </div>

        {/* Grid de filtros: sempre visível no desktop (md:block), colapsável no mobile */}
        <div
          id="filter-panel"
          className={cn(
            'border-t border-border px-4 pb-4 pt-3',
            filtersExpanded ? 'block' : 'hidden md:block',
          )}
        >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <FilterField label="Origem">
            <select
              value={filters.origin}
              onChange={(e) => set('origin', e.target.value)}
              className={selectCls}
            >
              <option value="">Todas</option>
              {origins.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </FilterField>

          <FilterField label="Destino">
            <select
              value={filters.destination}
              onChange={(e) => set('destination', e.target.value)}
              className={selectCls}
            >
              <option value="">Todos</option>
              {destinations.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </FilterField>

          <FilterField label="Classe">
            <select
              value={filters.cabinClass}
              onChange={(e) => set('cabinClass', e.target.value)}
              className={selectCls}
            >
              <option value="">Todas</option>
              {cabinClasses.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </FilterField>

          <FilterField label="Status">
            <select
              value={filters.status}
              onChange={(e) => set('status', e.target.value)}
              className={selectCls}
            >
              <option value="">Todos</option>
              {ALL_STATUSES.map((s) => (
                <option key={s} value={s}>{statusLabel(s)}</option>
              ))}
            </select>
          </FilterField>

          <FilterField label="Preço máximo (R$)">
            <input
              type="number"
              min={0}
              step={100}
              placeholder="Ex: 2000"
              value={filters.maxPrice}
              onChange={(e) => set('maxPrice', e.target.value)}
              className={cn(inputCls, 'w-full')}
            />
          </FilterField>

          <FilterField label="Score mínimo (0–100)">
            <input
              type="number"
              min={0}
              max={100}
              step={5}
              placeholder="Ex: 75"
              value={filters.minScore}
              onChange={(e) => set('minScore', e.target.value)}
              className={cn(inputCls, 'w-full')}
            />
          </FilterField>
        </div>
        </div> {/* fecha filter-panel */}
      </div>

      {/* Contagem — só exibe quando há resultados */}
      {filtered.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {filtered.length === 1 ? '1 oferta encontrada.' : `${filtered.length} ofertas encontradas.`}
        </p>
      )}

      {/* Grid de cards ou estado vazio */}
      {filtered.length === 0 ? (
        <EmptyFiltered
          filters={filters}
          onClear={() => setFilters(EMPTY_FILTERS)}
          onClearField={(field) => setFilters({ [field]: '' } as Partial<Filters>)}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((deal) => (
            <DealCard
              key={deal.id}
              deal={deal}
              onClick={(e) => {
                e.preventDefault()
                setSelectedDeal(deal)
              }}
            />
          ))}
        </div>
      )}

      {/* Modal — renderizado sobre o dashboard quando uma oferta é selecionada */}
      {selectedDeal && (
        <DealModal deal={selectedDeal} onClose={() => setSelectedDeal(null)} />
      )}
    </section>
  )
}

// --- Empty state inteligente ---

type Suggestion = {
  label: string   // descrição do problema
  action: string  // texto do botão
  field: keyof Filters
}

function buildSuggestions(filters: Filters): Suggestion[] {
  const all: Suggestion[] = [
    filters.maxPrice && {
      label: `Preço máximo de R$ ${filters.maxPrice} pode ser muito restritivo.`,
      action: 'Remover limite de preço',
      field: 'maxPrice' as keyof Filters,
    },
    filters.minScore && {
      label: `Score mínimo de ${filters.minScore} filtra muitas ofertas.`,
      action: 'Reduzir score mínimo',
      field: 'minScore' as keyof Filters,
    },
    filters.destination && {
      label: `Destino fixo "${filters.destination}" limita os resultados.`,
      action: 'Ver qualquer destino',
      field: 'destination' as keyof Filters,
    },
    filters.origin && {
      label: `Origem "${filters.origin}" pode não ter voos no momento.`,
      action: 'Remover filtro de origem',
      field: 'origin' as keyof Filters,
    },
    filters.status && {
      label: `Status "${statusLabel(filters.status as DealStatus)}" reduz as opções.`,
      action: 'Ver todos os status',
      field: 'status' as keyof Filters,
    },
    filters.cabinClass && {
      label: `Classe "${filters.cabinClass}" tem menos voos disponíveis.`,
      action: 'Ver todas as classes',
      field: 'cabinClass' as keyof Filters,
    },
  ].filter(Boolean) as Suggestion[]

  return all.slice(0, 3)
}

function buildHeadline(filters: Filters): string {
  const parts: string[] = []
  if (filters.origin && filters.destination) {
    parts.push(`${filters.origin} → ${filters.destination}`)
  } else if (filters.origin) {
    parts.push(`saindo de ${filters.origin}`)
  } else if (filters.destination) {
    parts.push(`para ${filters.destination}`)
  }
  if (filters.maxPrice) parts.push(`até R$ ${filters.maxPrice}`)
  if (filters.minScore) parts.push(`score ≥ ${filters.minScore}`)
  if (filters.cabinClass) parts.push(filters.cabinClass)

  return parts.length > 0
    ? `Nenhuma oferta ${parts.join(', ')}.`
    : 'Nenhuma oferta com os filtros aplicados.'
}

type EmptyFilteredProps = {
  filters: Filters
  onClear: () => void
  onClearField: (field: keyof Filters) => void
}

function EmptyFiltered({ filters, onClear, onClearField }: EmptyFilteredProps) {
  const hasFilters = Object.values(filters).some(Boolean)
  const suggestions = buildSuggestions(filters)

  if (!hasFilters) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-16 text-center">
        <svg className="mb-4 h-10 w-10 text-muted-foreground/40" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="2" />
          <path d="M12 2a10 10 0 0 1 10 10" />
          <path d="M12 6a6 6 0 0 1 6 6" />
        </svg>
        <p className="text-base font-medium">Nenhuma oferta disponível</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Volte mais tarde — o radar continua varrendo.
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-dashed border-border px-6 py-10">
      <div className="mx-auto max-w-md space-y-6 text-center">
        {/* Ícone */}
        <svg className="mx-auto h-10 w-10 text-muted-foreground/40" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m16.5 16.5 4 4" />
          <path d="m8.5 8.5 5 5m0-5-5 5" />
        </svg>

        {/* Título contextual */}
        <div className="space-y-1">
          <p className="text-base font-semibold">{buildHeadline(filters)}</p>
          <p className="text-sm text-muted-foreground">
            Tente ajustar um dos filtros abaixo para ampliar os resultados.
          </p>
        </div>

        {/* Sugestões contextuais */}
        {suggestions.length > 0 && (
          <ul className="space-y-2 text-left">
            {suggestions.map((s) => (
              <li
                key={s.field}
                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3"
              >
                <span className="text-sm text-muted-foreground">{s.label}</span>
                <button
                  type="button"
                  onClick={() => onClearField(s.field)}
                  className="shrink-0 rounded-md border border-border px-3 py-1 text-xs font-medium hover:bg-muted transition-colors"
                >
                  {s.action}
                </button>
              </li>
            ))}
          </ul>
        )}

        {/* Ações principais */}
        <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={onClear}
            className="rounded-md bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Limpar todos os filtros
          </button>
          <a
            href="/search?mode=flexible"
            className="rounded-md border border-border px-5 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            Tentar busca flexível →
          </a>
        </div>
      </div>
    </div>
  )
}
