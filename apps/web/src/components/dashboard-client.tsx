'use client'

import { useState, useMemo, useEffect, useCallback } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import type { Deal, DealStatus } from '@/lib/types'
import { DealCard } from '@/components/deal-card'
import { DealModal } from '@/components/deal-modal'
import { statusLabel } from '@/components/deal-status-badge'
import { AirportCombobox, isCountryValue, countryValueCC } from '@/components/airport-combobox'
import { COUNTRY_PT } from '@/lib/country-names'
import { useCurrency } from '@/contexts/currency-context'
import { convertAmount } from '@/lib/currency'
import { cn } from '@/lib/utils'
import { useUrlState } from '@/hooks/use-url-state'
import { loadSettings } from '@/components/settings-form'
import { OnboardingHints } from '@/components/onboarding-hints'

// ─── Constants ────────────────────────────────────────────────────────────────

const PAGE_SIZE = 12

const ALL_STATUSES: DealStatus[] = [
  'CANDIDATE', 'VERIFIED', 'STALE', 'EXPIRED', 'INCONSISTENT',
  // legacy values still accepted for older rows
  'ACTIVE', 'UNVERIFIED', 'REVALIDATED',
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

/** Resolve a raw filter value to a human-readable label. */
function filterLabel(value: string): string {
  if (!value) return ''
  if (isCountryValue(value)) {
    const cc = countryValueCC(value)
    return COUNTRY_PT[cc] ?? cc
  }
  return value
}

// ─── Quick Actions Bar ────────────────────────────────────────────────────────

interface QuickActionsBarProps {
  filters:       Filters
  onClearField:  (field: keyof Filters) => void
  onSetField:    (field: keyof Filters, value: string) => void
  onClearAll:    () => void
  currency:      string
}

/** Chip clicável — aparência diferente do painel de filtros para distinção visual */
function ActionChip({
  label,
  variant = 'default',
  onClick,
}: {
  label:    string
  variant?: 'default' | 'remove' | 'adjust' | 'nav'
  onClick?: () => void
}) {
  const cls: Record<string, string> = {
    default: 'border-border bg-muted text-muted-foreground hover:bg-muted/80',
    remove:  'border-red-200 bg-red-50 text-red-700 hover:bg-red-100',
    adjust:  'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100',
    nav:     'border-border bg-background text-foreground hover:bg-muted',
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
        cls[variant],
      )}
    >
      {label}
    </button>
  )
}

function QuickActionsBar({ filters, onClearField, onSetField, onClearAll, currency }: QuickActionsBarProps) {
  const isFiltered = Object.values(filters).some(Boolean)

  // Aumenta o preço máximo em 50% (arredondado a 50)
  function increaseMaxPrice() {
    const current = Number(filters.maxPrice)
    if (!current) return
    const next = Math.ceil((current * 1.5) / 50) * 50
    onSetField('maxPrice', String(next))
  }

  // Reduz o score mínimo em 10 pontos (mínimo 0)
  function reduceMinScore() {
    const current = Number(filters.minScore)
    if (!current) return
    const next = Math.max(0, current - 10)
    onSetField('minScore', next === 0 ? '' : String(next))
  }

  // Sem filtros activos — não renderiza a barra
  if (!isFiltered) return null

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">Ajuste rápido:</span>

      {/* Filtros activos como chips removíveis */}
      {filters.origin && (
        <ActionChip
          variant="remove"
          label={`✕ Origem: ${filterLabel(filters.origin)}`}
          onClick={() => onClearField('origin')}
        />
      )}
      {filters.destination && (
        <ActionChip
          variant="remove"
          label={`✕ Destino: ${filterLabel(filters.destination)}`}
          onClick={() => onClearField('destination')}
        />
      )}
      {filters.cabinClass && (
        <ActionChip
          variant="remove"
          label={`✕ Classe: ${filters.cabinClass}`}
          onClick={() => onClearField('cabinClass')}
        />
      )}
      {filters.status && (
        <ActionChip
          variant="remove"
          label={`✕ Status: ${statusLabel(filters.status as DealStatus)}`}
          onClick={() => onClearField('status')}
        />
      )}

      {/* Ajustes de limites numéricos */}
      {filters.maxPrice && (
        <ActionChip
          variant="adjust"
          label={`↑ Preço máximo +50% → ${currency} ${Math.ceil((Number(filters.maxPrice) * 1.5) / 50) * 50}`}
          onClick={increaseMaxPrice}
        />
      )}
      {filters.minScore && Number(filters.minScore) > 0 && (
        <ActionChip
          variant="adjust"
          label={`↓ Score mínimo −10 → ${Math.max(0, Number(filters.minScore) - 10)}`}
          onClick={reduceMinScore}
        />
      )}

      {/* Limpar tudo */}
      <ActionChip
        variant="default"
        label="✕ Limpar todos"
        onClick={onClearAll}
      />
    </div>
  )
}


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

export function DashboardClient({ deals, oneWay = false }: { deals: Deal[]; oneWay?: boolean }) {
  const { currency, rates } = useCurrency()
  const router   = useRouter()
  const pathname = usePathname()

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

      {/* ── Onboarding hints (só para novos utilizadores) ────────────────────── */}
      <OnboardingHints />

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

      {/* ── Trip-type toggle ─────────────────────────────────────────────────── */}
      <div className="flex items-center gap-1 rounded-lg border border-border bg-muted p-1 w-fit">
        <button
          type="button"
          onClick={() => router.push(pathname)}
          className={cn(
            'rounded-md px-4 py-1.5 text-sm font-medium transition-colors',
            !oneWay
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          ✈️ Ida e volta
        </button>
        <button
          type="button"
          onClick={() => router.push(`${pathname}?oneway=1`)}
          className={cn(
            'rounded-md px-4 py-1.5 text-sm font-medium transition-colors',
            oneWay
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          → Só ida
        </button>
      </div>

      {/* ── Quick actions (visível apenas quando há filtros activos) ───────────── */}
      <QuickActionsBar
        filters={filters}
        onClearField={(field) => set(field, '')}
        onSetField={(field, value) => set(field, value)}
        onClearAll={() => setFilters(EMPTY_FILTERS)}
        currency={currency}
      />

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
    filters.maxPrice    && { label: `Preço máximo pode ser muito restritivo.`,                              action: 'Remover limite de preço',   field: 'maxPrice'    as keyof Filters },
    filters.minScore    && { label: `Score mínimo de ${filters.minScore} filtra muito.`,                    action: 'Reduzir score mínimo',       field: 'minScore'    as keyof Filters },
    filters.destination && { label: `Destino "${filterLabel(filters.destination)}" limita resultados.`,     action: 'Ver qualquer destino',       field: 'destination' as keyof Filters },
    filters.origin      && { label: `Origem "${filterLabel(filters.origin)}" pode não ter voos no cache.`,  action: 'Remover filtro de origem',   field: 'origin'      as keyof Filters },
    filters.status      && { label: `Status "${statusLabel(filters.status as DealStatus)}" reduz as opções.`, action: 'Ver todos os status',     field: 'status'      as keyof Filters },
    filters.cabinClass  && { label: `Classe "${filters.cabinClass}" tem menos voos.`,                       action: 'Ver todas as classes',       field: 'cabinClass'  as keyof Filters },
  ].filter(Boolean).slice(0, 3) as Suggestion[]
}

type EmptyFilteredProps = {
  filters:       Filters
  onClear:       () => void
  onClearField:  (field: keyof Filters) => void
}

/** Build a /search/results URL for a live search given the current filters. */
function buildLiveSearchUrl(filters: Filters): string | null {
  // Need at least origin or destination to make a useful search
  if (!filters.origin && !filters.destination) return null

  const today = new Date().toISOString().slice(0, 10)
  const in3m  = (() => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + 3); return d.toISOString().slice(0, 10) })()

  // Country values can't be passed directly to results page — redirect to search form
  if (isCountryValue(filters.origin) || isCountryValue(filters.destination)) {
    const p = new URLSearchParams({ mode: 'anywhere' })
    if (filters.origin && !isCountryValue(filters.origin)) p.set('origin', filters.origin)
    return `/search?${p.toString()}`
  }

  const p = new URLSearchParams({ departureFrom: today, departureTo: in3m })
  if (filters.origin)      p.set('origin',      filters.origin)
  if (filters.destination) p.set('destination', filters.destination)
  return `/search/results?${p.toString()}`
}

function EmptyFiltered({ filters, onClear, onClearField }: EmptyFilteredProps) {
  const hasFilters  = Object.values(filters).some(Boolean)
  const suggestions = buildSuggestions(filters)
  const liveUrl     = buildLiveSearchUrl(filters)

  const destLabel   = filters.destination ? filterLabel(filters.destination) : null
  const originLabel = filters.origin      ? filterLabel(filters.origin)      : null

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
          <p className="text-base font-semibold">Nenhuma oferta no cache com estes filtros.</p>
          <p className="text-sm text-muted-foreground">
            O radar cobre rotas europeias pré-configuradas. Para destinos como o Brasil, EUA ou outros intercontinentais, usa a busca ao vivo.
          </p>
        </div>

        {/* Live search CTA — shown when origin/destination are set */}
        {liveUrl && (filters.destination || filters.origin) && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-left dark:border-emerald-800 dark:bg-emerald-950/30">
            <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
              🔍 Buscar ao vivo
            </p>
            <p className="mt-1 text-sm text-emerald-700 dark:text-emerald-400">
              {originLabel && destLabel
                ? `Pesquisar voos de ${originLabel} para ${destLabel} em tempo real via Travelpayouts (TAP, LATAM, Iberia, EasyJet e mais).`
                : originLabel
                ? `Pesquisar voos partindo de ${originLabel} em tempo real.`
                : `Pesquisar voos para ${destLabel} em tempo real.`}
            </p>
            <a
              href={liveUrl}
              className="mt-3 inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
            >
              Buscar agora
              <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden>
                <path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </a>
          </div>
        )}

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
