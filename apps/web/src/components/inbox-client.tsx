'use client'

import { useState, useMemo, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import {
  INBOX_TABS,
  getInboxTab,
  loadInboxInteractions,
  saveInboxInteractions,
  type InboxDeal,
  type InboxTab,
} from '@/lib/inbox-data'
import { DealStatusBadge } from '@/components/deal-status-badge'
import { ScoreBadge } from '@/components/score-badge'
import { useCurrency } from '@/contexts/currency-context'

type Props = {
  deals: InboxDeal[]
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

// ─── Interaction icons ────────────────────────────────────────────────────────

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  )
}

function EyeOffIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  )
}

function EyeIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

// ─── Card compacto para a inbox ───────────────────────────────────────────────

function InboxCard({
  deal,
  onToggleFavorite,
  onToggleIgnore,
}: {
  deal: InboxDeal
  onToggleFavorite: (id: string) => void
  onToggleIgnore:   (id: string) => void
}) {
  const { formatPrice } = useCurrency()
  const isIgnored = deal.ignored ?? false

  return (
    <div className="group relative flex flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-sm transition-shadow hover:shadow-md">
      {/* Rota + status */}
      <div className="flex items-start justify-between gap-2">
        <Link
          href={`/deals/${deal.id}`}
          className="flex items-center gap-2 hover:text-primary transition-colors"
        >
          <div className="flex flex-col leading-tight">
            <span className="text-base font-bold tracking-tight">
              {deal.originCity ?? deal.origin}
            </span>
            {deal.originCity && (
              <span className="text-xs text-muted-foreground">{deal.origin}</span>
            )}
          </div>
          <span className="text-sm text-muted-foreground" aria-hidden="true">→</span>
          <div className="flex flex-col leading-tight">
            <span className="text-base font-bold tracking-tight">
              {deal.destinationCity ?? deal.destination}
            </span>
            {deal.destinationCity && (
              <span className="text-xs text-muted-foreground">{deal.destination}</span>
            )}
          </div>
        </Link>
        {deal.status && <DealStatusBadge status={deal.status} />}
      </div>

      {/* Preço + companhia */}
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="text-2xl font-extrabold tracking-tight">
            {formatPrice(deal.price, deal.currency)}
          </p>
          <p className="text-xs text-muted-foreground">
            {deal.airline}
            {deal.cabinClass ? ` · ${deal.cabinClass}` : ''}
            {deal.stops === 0 ? ' · Direto' : ` · ${deal.stops} escala${deal.stops > 1 ? 's' : ''}`}
          </p>
        </div>

        {/* Score de oportunidade */}
        {deal.opportunityScore != null && (
          <ScoreBadge score={deal.opportunityScore} label="Oportunidade" />
        )}
      </div>

      {/* Datas */}
      <div className="flex items-center gap-3 border-t border-border pt-2 text-xs text-muted-foreground">
        <span>Ida: {formatDate(deal.departureAt)}</span>
        {deal.returnAt && (
          <>
            <span aria-hidden="true">·</span>
            <span>Volta: {formatDate(deal.returnAt)}</span>
          </>
        )}
      </div>

      {/* Ações: favoritar / ignorar */}
      <div className="flex items-center gap-2 border-t border-border pt-2">
        <button
          type="button"
          onClick={() => onToggleFavorite(deal.id)}
          aria-label={deal.favorited ? 'Remover dos favoritos' : 'Favoritar oferta'}
          className={cn(
            'flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
            deal.favorited
              ? 'bg-pink-100 text-pink-700 hover:bg-pink-200'
              : 'bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground',
          )}
        >
          <HeartIcon filled={deal.favorited ?? false} />
          {deal.favorited ? 'Favoritada' : 'Favoritar'}
        </button>

        <button
          type="button"
          onClick={() => onToggleIgnore(deal.id)}
          aria-label={isIgnored ? 'Restaurar oferta' : 'Ignorar oferta'}
          className={cn(
            'flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
            isIgnored
              ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              : 'bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground',
          )}
        >
          {isIgnored ? <EyeIcon /> : <EyeOffIcon />}
          {isIgnored ? 'Restaurar' : 'Ignorar'}
        </button>
      </div>
    </div>
  )
}

// ─── Estado vazio por aba ─────────────────────────────────────────────────────

function EmptyTab({ message, detail }: { message: string; detail: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-16 text-center">
      <svg
        className="mb-4 h-10 w-10 text-muted-foreground/40"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
      </svg>
      <p className="text-base font-medium">{message}</p>
      <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
    </div>
  )
}

// ─── Componente principal ─────────────────────────────────────────────────────

export function InboxClient({ deals: initialDeals }: Props) {
  const [activeTab, setActiveTab] = useState<InboxTab>('unmissable')

  // Interaction state: sets of deal IDs
  const [favorited, setFavorited] = useState<Set<string>>(new Set())
  const [ignored,   setIgnored]   = useState<Set<string>>(new Set())
  const [hydrated,  setHydrated]  = useState(false)

  // Hydrate from localStorage on first render (avoids SSR mismatch)
  useEffect(() => {
    const stored = loadInboxInteractions()
    setFavorited(stored.favorited)
    setIgnored(stored.ignored)
    setHydrated(true)
  }, [])

  // Persist whenever interactions change (skip initial empty state)
  useEffect(() => {
    if (!hydrated) return
    saveInboxInteractions(favorited, ignored)
  }, [favorited, ignored, hydrated])

  const toggleFavorite = useCallback((id: string) => {
    setFavorited((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else {
        next.add(id)
        // Un-ignore when favoriting
        setIgnored((ig) => { const n = new Set(ig); n.delete(id); return n })
      }
      return next
    })
  }, [])

  const toggleIgnore = useCallback((id: string) => {
    setIgnored((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else {
        next.add(id)
        // Un-favorite when ignoring
        setFavorited((fav) => { const n = new Set(fav); n.delete(id); return n })
      }
      return next
    })
  }, [])

  // Merge server-fetched deals with client interaction state
  const deals = useMemo<InboxDeal[]>(() => (
    initialDeals.map((d) => ({
      ...d,
      favorited: favorited.has(d.id),
      ignored:   ignored.has(d.id),
    }))
  ), [initialDeals, favorited, ignored])

  // Group by tab
  const byTab = useMemo(() => {
    const map = new Map<InboxTab, InboxDeal[]>()
    for (const tab of INBOX_TABS) map.set(tab.id, [])
    for (const deal of deals) {
      const tab = getInboxTab(deal)
      map.get(tab)!.push(deal)
    }
    return map
  }, [deals])

  const currentDeals = byTab.get(activeTab) ?? []
  const currentMeta  = INBOX_TABS.find((t) => t.id === activeTab)!

  return (
    <section className="space-y-6">
      {/* Barra de abas */}
      <div
        className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-muted/40 p-1"
        role="tablist"
        aria-label="Abas da inbox"
      >
        {INBOX_TABS.map((tab) => {
          const count    = byTab.get(tab.id)?.length ?? 0
          const isActive = tab.id === activeTab

          return (
            <button
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              aria-controls={`tabpanel-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground hover:bg-background/60',
              )}
            >
              {tab.label}
              {count > 0 && (
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums',
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted-foreground/20 text-muted-foreground',
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Conteúdo da aba ativa */}
      <div
        id={`tabpanel-${activeTab}`}
        role="tabpanel"
        aria-label={currentMeta.label}
      >
        {currentDeals.length === 0 ? (
          <EmptyTab
            message={currentMeta.emptyMessage}
            detail={currentMeta.emptyDetail}
          />
        ) : (
          <>
            <p className="mb-4 text-sm text-muted-foreground">
              {currentDeals.length === 1
                ? '1 oferta'
                : `${currentDeals.length} ofertas`}
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {currentDeals.map((deal) => (
                <InboxCard
                  key={deal.id}
                  deal={deal}
                  onToggleFavorite={toggleFavorite}
                  onToggleIgnore={toggleIgnore}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  )
}
