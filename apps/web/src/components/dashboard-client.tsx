'use client'

import { useState, useMemo, useEffect, useCallback } from 'react'
import type { Deal, DealStatus } from '@/lib/types'
import { DealCard } from '@/components/deal-card'
import { DealModal } from '@/components/deal-modal'
import { statusLabel } from '@/components/deal-status-badge'
import { AirportCombobox, isCountryValue, countryValueCC } from '@/components/airport-combobox'
import { useCurrency } from '@/contexts/currency-context'
import { convertAmount } from '@/lib/currency'
import { cn } from '@/lib/utils'
import { useUrlState } from '@/hooks/use-url-state'
import { loadSettings } from '@/components/settings-form'

// ─── Constants ────────────────────────────────────────────────────────────────

const PAGE_SIZE = 12

const ALL_STATUSES: DealStatus[] = [
  'ACTIVE', 'EXPIRED', 'UNVERIFIED', 'REVALIDATED',
  'POSSIBLE_ERROR', 'LOW_CONFIDENCE', 'NEEDS_REVIEW',
]

type SortKey = 'price_asc' | 'price_desc' | 'score_desc' | 'date_asc' | 'route_az'

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'price_asc',  label: 'Preço: menor primeiro' },
  { value: 'price_desc', label: 'Preço: maior primeiro' },
  { value: 'score_desc', label: 'Melhor oportunidade'   },
  { value: 'date_asc',   label: 'Data: mais próxima'    },
  { value: 'route_az',   label: 'Destino A → Z'         },
]

/** Returns a stable comparator for the given sort key. */
function makeSortCmp(key: SortKey): (a: Deal, b: Deal) => number {
  switch (key) {
    case 'price_asc':  return (a, b) => a.price - b.price
    case 'price_desc': return (a, b) => b.price - a.price
    case 'score_desc': return (a, b) => (b.opportunityScore ?? -1) - (a.opportunityScore ?? -1)
    case 'date_asc':   return (a, b) => new Date(a.departureAt).getTime() - new Date(b.departureAt).getTime()
    case 'route_az':   return (a, b) => a.destination.localeCompare(b.destination)
    default:           return () => 0
  }
}

/** Index of a deal's origin in preferredAirports, or a high number if not found. */
function airportPriority(origin: string, preferred: string[]): number {
  const idx = preferred.indexOf(origin)
  return idx >= 0 ? idx : 9999
}

// ─── Filter shape ─────────────────────────────────────────────────────────────

type Filters = {
  origin:      string
  destination: string
  cabinClass:  string
  status:      string
  maxPrice:    string
  minScore:    string
}

const EMPTY_FILTERS: Filters = {
  origin: '', destination: '', cabinClass: '',
  status: '', maxPrice: '', minScore: '',
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function unique<T>(arr: T[]): T[] { return [...new Set(arr)] }


// ─── Sub-components ───────────────────────────────────────────────────────────

function FilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

const fieldCls =
  'rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

// ─── Main component ───────────────────────────────────────────────────────────

export function DashboardClient({ deals }: { deals: Deal[] }) {
  const { currency, rates } = useCurrency()

  const [filters, setFilters]         = useUrlState<Filters>(EMPTY_FILTERS)
  const [selectedDeal, setSelectedDeal] = useState<Deal | null>(null)
  const [filtersExpanded, setFiltersExpanded] = useState(false)
  const [sortKey, setSortKey]           = useState<SortKey>('price_asc')
  const [priceTarget, setPriceTarget]   = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  /** Ordered list of preferred origin airports loaded from settings */
  const [preferredAirports, setPreferredAirports] = useState<string[]>([])

  const cabinClasses = useMemo(
    () => unique(deals.map((d) => d.cabinClass).filter(Boolean) as string[]).sort(),
    [deals],
  )

  // ── Filter ──────────────────────────────────────────────────────────────────
  const filtered = useMemo(() => {
    const maxPrice = filters.maxPrice ? Number(filters.maxPrice) : Infinity
    const minScore = filters.minScore ? Number(filters.minScore) : 0

    // Origin filtering:
    // • Explicit filter panel selection → use that single origin
    // • Otherwise → restrict to preferred airports (if any are set)
    const allowedOrigins: Set<string> | null =
      filters.origin
        ? new Set([filters.origin])
        : preferredAirports.length > 0
          ? new Set(preferredAirports)
          : null  // null = no restriction, show everything

    return deals.filter((d) => {
      if (allowedOrigins && !allowedOrigins.has(d.origin)) return false

      // Destination filter — supports both IATA ("REC") and country ("_country_BR")
      if (filters.destination) {
        if (isCountryValue(filters.destination)) {
          const cc = countryValueCC(filters.destination)
          if (d.destinationCountryCode !== cc) return false
        } else {
          if (d.destination !== filters.destination) return false
        }
      }

      // Origin filter also supports country values (less common but consistent)
      if (filters.origin && isCountryValue(filters.origin)) {
        const cc = countryValueCC(filters.origin)
        if (d.originCountryCode !== cc) return false
      }

      if (filters.cabinClass && d.cabinClass !== filters.cabinClass)  return false
      if (filters.status     && d.status     !== filters.status)      return false
      if (d.price > maxPrice)                                          return false
      if (filters.minScore && d.opportunityScore != null && d.opportunityScore < minScore) return false
      return true
    })
  }, [deals, filters, preferredAirports])

  // ── Sort ────────────────────────────────────────────────────────────────────
  // Primary: airport priority (position in user's preferred list)
  // Secondary: user's chosen sort key
  const sorted = useMemo(() => {
    const cmp = makeSortCmp(sortKey)
    return [...filtered].sort((a, b) => {
      // Only apply airport priority when showing multi-airport results
      if (!filters.origin && preferredAirports.length > 1) {
        const diff = airportPriority(a.origin, preferredAirports)
                   - airportPriority(b.origin, preferredAirports)
        if (diff !== 0) return diff
      }
      return cmp(a, b)
    })
  }, [filtered, sortKey, preferredAirports, filters.origin])

  // Reset pagination whenever the result set or sort changes
  useEffect(() => { setVisibleCount(PAGE_SIZE) }, [filtered, sortKey])

  // Load preferred airports from settings on mount
  useEffect(() => {
    try {
      const stored = loadSettings()
      if (stored.preferredAirports.length > 0) {
        setPreferredAirports(stored.preferredAirports)
      }
    } catch {
      // localStorage unavailable — silently ignore
    }
  }, []) // runs once on mount

  // ── Price-target highlight ───────────────────────────────────────────────────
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

  // ── Helpers ─────────────────────────────────────────────────────────────────
  function set(field: keyof Filters, value: string) {
    setFilters({ [field]: value } as Partial<Filters>)
  }

  const isFiltered   = Object.values(filters).some(Boolean)
  const visible      = sorted.slice(0, visibleCount)
  const hasMore      = visibleCount < sorted.length

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <section className="space-y-6">

      {/* ── Filter panel ────────────────────────────────────────────────────── */}
      <div className="rounded-lg border border-border bg-card shadow-sm">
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

        <div
          id="filter-panel"
          className={cn(
            'border-t border-border px-4 pb-4 pt-3',
            filtersExpanded ? 'block' : 'hidden md:block',
          )}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <AirportCombobox
              value={filters.origin}
              onChange={(code) => set('origin', code)}
              label="Origem"
              placeholder="Todas"
            />
            <AirportCombobox
              value={filters.destination}
              onChange={(code) => set('destination', code)}
              label="Destino"
              placeholder="Todos"
            />
            <FilterField label="Classe">
              <select value={filters.cabinClass} onChange={(e) => set('cabinClass', e.target.value)} className={fieldCls}>
                <option value="">Todas</option>
                {cabinClasses.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </FilterField>
            <FilterField label="Status">
              <select value={filters.status} onChange={(e) => set('status', e.target.value)} className={fieldCls}>
                <option value="">Todos</option>
                {ALL_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
              </select>
            </FilterField>
            <FilterField label="Preço máximo">
              <input
                type="number" min={0} step={100}
                placeholder={`Ex: ${currency === 'BRL' ? '2000' : '400'}`}
                value={filters.maxPrice}
                onChange={(e) => set('maxPrice', e.target.value)}
                className={cn(fieldCls, 'w-full')}
              />
            </FilterField>
            <FilterField label="Score mínimo (0–100)">
              <input
                type="number" min={0} max={100} step={5}
                placeholder="Ex: 75"
                value={filters.minScore}
                onChange={(e) => set('minScore', e.target.value)}
                className={cn(fieldCls, 'w-full')}
              />
            </FilterField>
          </div>
        </div>
      </div>

      {/* ── Toolbar: count + sort + price target ─────────────────────────────── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">

        {/* Count + highlight summary */}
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

        {/* Sort + price-target controls */}
        <div className="flex flex-wrap items-center gap-3">

          {/* Price target highlight input */}
          <div className="flex items-center gap-1.5">
            <label className="text-xs text-muted-foreground whitespace-nowrap">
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
                'w-44 placeholder:text-xs',
                priceTarget && 'border-emerald-400 ring-1 ring-emerald-200',
              )}
              title="Ofertas abaixo deste valor serão destacadas em verde"
            />
          </div>

          {/* Sort select */}
          <div className="flex items-center gap-1.5">
            <label className="text-xs text-muted-foreground whitespace-nowrap">Ordenar:</label>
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

      {/* ── Grid or empty state ───────────────────────────────────────────────── */}
      {sorted.length === 0 ? (
        <EmptyFiltered
          filters={filters}
          onClear={() => setFilters(EMPTY_FILTERS)}
          onClearField={(field) => setFilters({ [field]: '' } as Partial<Filters>)}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((deal) => (
              <DealCard
                key={deal.id}
                deal={deal}
                highlighted={isHighlighted(deal)}
                onClick={(e) => {
                  e.preventDefault()
                  setSelectedDeal(deal)
                }}
              />
            ))}
          </div>

          {/* Load-more button */}
          {hasMore && (
            <div className="flex flex-col items-center gap-3 py-4">
              <p className="text-sm text-muted-foreground">
                Mostrando {visibleCount} de {sorted.length} ofertas
              </p>
              <button
                type="button"
                onClick={() => setVisibleCount((n) => Math.min(n + PAGE_SIZE, sorted.length))}
                className="rounded-md border border-border px-6 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                Ver mais {Math.min(PAGE_SIZE, sorted.length - visibleCount)} ofertas
              </button>
            </div>
          )}
        </>
      )}

      {/* Modal */}
      {selectedDeal && (
        <DealModal deal={selectedDeal} onClose={() => setSelectedDeal(null)} />
      )}
    </section>
  )
}

// ─── Empty state inteligente ──────────────────────────────────────────────────

type Suggestion = { label: string; action: string; field: keyof Filters }

function buildSuggestions(filters: Filters): Suggestion[] {
  return [
    filters.maxPrice    && { label: `Preço máximo pode ser muito restritivo.`,              action: 'Remover limite de preço',  field: 'maxPrice'    as keyof Filters },
    filters.minScore    && { label: `Score mínimo de ${filters.minScore} filtra muito.`,    action: 'Reduzir score mínimo',      field: 'minScore'    as keyof Filters },
    filters.destination && { label: `Destino "${filters.destination}" limita resultados.`,  action: 'Ver qualquer destino',      field: 'destination' as keyof Filters },
    filters.origin      && { label: `Origem "${filters.origin}" pode não ter voos.`,        action: 'Remover filtro de origem',  field: 'origin'      as keyof Filters },
    filters.status      && { label: `Status "${statusLabel(filters.status as DealStatus)}" reduz as opções.`, action: 'Ver todos os status', field: 'status' as keyof Filters },
    filters.cabinClass  && { label: `Classe "${filters.cabinClass}" tem menos voos.`,       action: 'Ver todas as classes',      field: 'cabinClass'  as keyof Filters },
  ].filter(Boolean).slice(0, 3) as Suggestion[]
}

type EmptyFilteredProps = {
  filters:       Filters
  onClear:       () => void
  onClearField:  (field: keyof Filters) => void
}

function EmptyFiltered({ filters, onClear, onClearField }: EmptyFilteredProps) {
  const hasFilters  = Object.values(filters).some(Boolean)
  const suggestions = buildSuggestions(filters)

  if (!hasFilters) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-16 text-center">
        <svg className="mb-4 h-10 w-10 text-muted-foreground/40" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="2" /><path d="M12 2a10 10 0 0 1 10 10" /><path d="M12 6a6 6 0 0 1 6 6" />
        </svg>
        <p className="text-base font-medium">Nenhuma oferta disponível</p>
        <p className="mt-1 text-sm text-muted-foreground">Volte mais tarde — o radar continua varrendo.</p>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-dashed border-border px-6 py-10">
      <div className="mx-auto max-w-md space-y-6 text-center">
        <svg className="mx-auto h-10 w-10 text-muted-foreground/40" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" /><path d="m16.5 16.5 4 4" /><path d="m8.5 8.5 5 5m0-5-5 5" />
        </svg>
        <div className="space-y-1">
          <p className="text-base font-semibold">Nenhuma oferta com os filtros aplicados.</p>
          <p className="text-sm text-muted-foreground">Ajuste um dos filtros abaixo para ampliar os resultados.</p>
        </div>
        {suggestions.length > 0 && (
          <ul className="space-y-2 text-left">
            {suggestions.map((s) => (
              <li key={s.field} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
                <span className="text-sm text-muted-foreground">{s.label}</span>
                <button
                  type="button"
                  onClick={() => onClearField(s.field)}
                  className="shrink-0 rounded-md border border-border px-3 py-1 text-xs font-medium transition-colors hover:bg-muted"
                >
                  {s.action}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={onClear}
            className="rounded-md bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Limpar todos os filtros
          </button>
        </div>
      </div>
    </div>
  )
}
