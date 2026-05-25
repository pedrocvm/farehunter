'use client'

import Link from 'next/link'
import { cn } from '@/lib/utils'
import { ScoreBadge } from '@/components/score-badge'
import { useCurrency } from '@/contexts/currency-context'
import { airlineDisplayName } from '@/lib/booking-urls'
import type { Deal, DealStatus } from '@/lib/types'

// Re-exporta Deal para que importações existentes de '@/components/deal-card'
// continuem funcionando sem alteração nos consumers.
export type { Deal }

function formatDate(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}

/** Returns a human-readable age string: "há 2h", "há 3 dias", etc. */
function formatAge(iso: string): string {
  const diffMs  = Date.now() - new Date(iso).getTime()
  const minutes = Math.floor(diffMs / 60_000)
  const hours   = Math.floor(diffMs / 3_600_000)
  const days    = Math.floor(diffMs / 86_400_000)

  if (minutes < 60) return `há ${minutes}min`
  if (hours   < 24) return `há ${hours}h`
  if (days    === 1) return `há 1 dia`
  return `há ${days} dias`
}

function formatDuration(duration: Deal['duration']): string | null {
  if (duration == null) return null
  if (typeof duration === 'number') {
    const h = Math.floor(duration / 60)
    const m = duration % 60
    return m === 0 ? `${h}h` : `${h}h${m}m`
  }
  return duration
}

function StopsLabel({ stops }: { stops: number }) {
  if (stops === 0) return <>direto</>
  if (stops === 1) return <>1 escala</>
  return <>{stops} escalas</>
}

// --- Badge de qualidade ---
function QualityBadge({ score }: { score?: number }) {
  if (score == null) return null
  if (score >= 90)
    return (
      <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">
        ✨ imperdível
      </span>
    )
  if (score >= 75)
    return (
      <span className="shrink-0 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-700">
        ⭐ boa oportunidade
      </span>
    )
  return null
}

// Badge de alerta para status não-nominais
function AlertBadge({ status, confidenceScore }: { status?: DealStatus; confidenceScore?: number }) {
  if (status === 'EXPIRED')
    return (
      <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">
        expirada
      </span>
    )
  if (status === 'INCONSISTENT')
    return (
      <span className="shrink-0 rounded-full bg-orange-100 px-2.5 py-1 text-xs font-medium text-orange-700">
        preço mudou
      </span>
    )
  if (status === 'STALE')
    return (
      <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-700">
        desactualizada
      </span>
    )
  if (status === 'POSSIBLE_ERROR' || status === 'NEEDS_REVIEW')
    return (
      <span className="shrink-0 rounded-full bg-orange-100 px-2.5 py-1 text-xs font-medium text-orange-700">
        precisa revisão
      </span>
    )
  if (status === 'LOW_CONFIDENCE' || (confidenceScore != null && confidenceScore < 50))
    return (
      <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-700">
        baixa confiança
      </span>
    )
  // CANDIDATE (or legacy UNVERIFIED) — discovered but not yet confirmed
  if (status === 'CANDIDATE' || status === 'UNVERIFIED')
    return (
      <span className="shrink-0 rounded-full bg-blue-100 px-2.5 py-1 text-xs font-medium text-blue-700">
        a verificar
      </span>
    )
  return null
}

// --- Urgência ---

export type UrgencyLevel = 'expiring-soon' | 'high-risk' | null

/**
 * Deriva o nível de urgência de uma oferta.
 *
 * Prioridade:
 * 1. expiresAt real (quando disponível)
 * 2. Fallback mock baseado em opportunityScore + hash do ID
 *    (garante variação determinística sem ser aleatório por render)
 */
export function deriveUrgency(deal: Deal): UrgencyLevel {
  // Deals já mortas não precisam de urgência
  if (deal.status === 'EXPIRED' || deal.status === 'STALE') return null

  // Real: usa a data de expiração da fonte quando disponível
  if (deal.expiresAt) {
    const hoursLeft = (new Date(deal.expiresAt).getTime() - Date.now()) / 3_600_000
    if (hoursLeft <= 0)  return null
    if (hoursLeft <= 6)  return 'expiring-soon'
    if (hoursLeft <= 24) return 'high-risk'
    return null
  }

  // Mock: melhores ofertas "somem" mais rápido — simulado via hash do ID
  const score = deal.opportunityScore
  if (score == null || score < 75) return null
  // Último codepoint do id como variação determinística
  const v = deal.id.codePointAt(deal.id.length - 1) ?? 0
  if (score >= 90) return v % 3 === 0 ? 'expiring-soon' : 'high-risk'
  if (score >= 80) return v % 3 === 0 ? 'high-risk' : null
  return null
}

function UrgencyBadge({ level }: { level: UrgencyLevel }) {
  if (!level) return null
  if (level === 'expiring-soon')
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700">
        {/* Ícone de relógio */}
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden>
          <circle cx="6" cy="6" r="5" stroke="currentColor" strokeWidth="1.5"/>
          <path d="M6 3.5V6l1.5 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
        expira em breve
      </span>
    )
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-700">
      {/* Ícone de chama */}
      <svg width="9" height="10" viewBox="0 0 10 12" fill="currentColor" aria-hidden>
        <path d="M5 0C5 0 8 3 8 6a3 3 0 0 1-6 0c0-1.5 1-3 1-3S4 4.5 4 5.5a1 1 0 0 0 2 0C6 4 5 0 5 0Z"/>
      </svg>
      alta demanda
    </span>
  )
}

// --- Componente principal ---

type DealCardProps = {
  deal: Deal
  onClick?: (e: React.MouseEvent) => void
  /** Quando true, o card recebe destaque visual de "abaixo da meta de preço" */
  highlighted?: boolean
}

export function DealCard({ deal, onClick, highlighted = false }: DealCardProps) {
  const { formatPrice } = useCurrency()
  const duration  = formatDuration(deal.duration)
  const urgency   = deriveUrgency(deal)
  const hasScores =
    deal.opportunityScore != null ||
    deal.confidenceScore != null ||
    deal.personalFitScore != null

  return (
    <article
      className={cn(
        'group relative flex h-full flex-col gap-3 rounded-lg border bg-card p-5 shadow-sm',
        'transition-all hover:shadow-md',
        !highlighted && 'border-border hover:border-foreground/25',
        highlighted && [
          'border-emerald-400/70',
          'shadow-[0_0_0_1px_theme(colors.emerald.200),0_4px_12px_theme(colors.emerald.100)]',
          'hover:border-emerald-500 hover:shadow-[0_0_0_1px_theme(colors.emerald.300),0_6px_20px_theme(colors.emerald.150)]',
        ],
        deal.status === 'EXPIRED' && 'opacity-60',
      )}
    >
      {/* Stretched background link — covers the whole card except the booking button */}
      <Link
        href={`/deals/${deal.id}`}
        {...(onClick !== undefined && { onClick })}
        aria-label={`Ver detalhes: ${deal.originCity ?? deal.origin} → ${deal.destinationCity ?? deal.destination}`}
        className="absolute inset-0 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
        {/* Chip "Abaixo da meta" — visível só no estado destacado */}
        {highlighted && (
          <div className="absolute -top-3 left-4">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2.5 py-0.5 text-xs font-semibold text-white shadow-sm">
              🎯 Abaixo da sua meta
            </span>
          </div>
        )}

        {/* Cabeçalho: rota + badges */}
        {/* flex-wrap permite que os badges caiam para uma segunda linha quando não há espaço */}
        <header className={cn('flex flex-wrap items-start justify-between gap-x-3 gap-y-2', highlighted && 'mt-1')}>
          {/* Rota com destaque */}
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex flex-col leading-tight">
              <span className="text-base font-bold tracking-tight">
                {deal.originCity ?? deal.origin}
              </span>
              {deal.originCity && (
                <span className="text-xs text-muted-foreground">{deal.origin}</span>
              )}
            </div>
            <span className="text-base text-muted-foreground" aria-hidden="true">→</span>
            <div className="flex flex-col leading-tight">
              <span className="text-base font-bold tracking-tight">
                {deal.destinationCity ?? deal.destination}
              </span>
              {deal.destinationCity && (
                <span className="text-xs text-muted-foreground">{deal.destination}</span>
              )}
            </div>
          </div>

          {/* Badges: qualidade, urgência e alertas */}
          <div className="flex flex-wrap justify-end gap-1.5">
            <QualityBadge score={deal.opportunityScore} />
            <UrgencyBadge level={urgency} />
            <AlertBadge status={deal.status} confidenceScore={deal.confidenceScore} />
          </div>
        </header>

        {/* Preço: hierarquia visual principal */}
        <div className="flex items-end gap-2">
          <div className="flex items-baseline gap-1.5">
            <span
              className={cn(
                'text-3xl font-extrabold tracking-tight',
                highlighted && 'text-emerald-700',
              )}
            >
              {formatPrice(deal.price, deal.currency)}
            </span>
            {deal.cabinClass && (
              <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                {deal.cabinClass}
              </span>
            )}
          </div>
          {/* Trip type label — always visible to avoid price ambiguity */}
          <span className={cn(
            'mb-0.5 rounded px-2 py-0.5 text-xs font-medium',
            deal.tripType === 'ROUND_TRIP'
              ? 'bg-blue-100 text-blue-700'
              : 'bg-slate-100 text-slate-600',
          )}>
            {deal.tripType === 'ROUND_TRIP' ? 'ida + volta' : 'só ida'}
          </span>
        </div>

        {/* Linha secundária: companhia + escalas + duração */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{deal.airline}</span>
          <span aria-hidden="true">·</span>
          <span><StopsLabel stops={deal.stops} /></span>
          {duration && (
            <>
              <span aria-hidden="true">·</span>
              <span>{duration}</span>
            </>
          )}
        </div>

        {/* Datas */}
        <div className="flex items-center gap-2 text-sm">
          <span className="text-xs text-muted-foreground">Ida:</span>
          <span className="rounded-md bg-muted px-2 py-1 font-medium">
            {formatDate(deal.departureAt)}
          </span>
          {deal.returnAt && (
            <>
              <span className="text-xs text-muted-foreground">Volta:</span>
              <span className="rounded-md bg-muted px-2 py-1 font-medium">
                {formatDate(deal.returnAt)}
              </span>
            </>
          )}
        </div>

        {/* Scores — só aparecem se ao menos um existir */}
        {hasScores && (
          <div className="mt-auto flex flex-wrap gap-1.5 border-t border-border pt-3">
            {deal.opportunityScore != null && (
              <ScoreBadge label="Oportunidade" score={deal.opportunityScore} />
            )}
            {deal.confidenceScore != null && (
              <ScoreBadge label="Confiança" score={deal.confidenceScore} />
            )}
            {deal.personalFitScore != null && (
              <ScoreBadge label="Fit" score={deal.personalFitScore} />
            )}
          </div>
        )}

        {/* CTA — booking buttons */}
        {deal.bookingUrl && (
          <div className="relative z-10 mt-auto border-t border-border pt-3 space-y-2">
            {deal.tripType === 'ROUND_TRIP' && deal.returnBookingUrl ? (
              /* Ryanair round trip: two legs sold separately */
              <div className="flex gap-2">
                <a
                  href={deal.bookingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className={cn(
                    'flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors',
                    highlighted
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-primary text-primary-foreground hover:bg-primary/90',
                  )}
                >
                  Reservar ida
                  <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden>
                    <path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </a>
                <a
                  href={deal.returnBookingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className={cn(
                    'flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors',
                    highlighted
                      ? 'bg-emerald-500 text-white hover:bg-emerald-600'
                      : 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
                  )}
                >
                  Reservar volta
                  <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden>
                    <path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </a>
              </div>
            ) : (
              /* Primary booking button */
              <a
                href={deal.bookingUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className={cn(
                  'flex w-full items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-colors',
                  highlighted
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-primary text-primary-foreground hover:bg-primary/90',
                )}
              >
                {deal.source === 'ryanair' ? 'Reservar no Ryanair'
                  : deal.source === 'wizzair' ? 'Reservar na Wizz Air'
                  : deal.source === 'tap' ? 'Reservar na TAP'
                  : 'Buscar no Skyscanner'}
                <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden>
                  <path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </a>
            )}

            {/* Direct airline link (secondary) — only for non-Ryanair TP fares */}
            {deal.altBookingUrl && deal.source !== 'ryanair' && (
              <a
                href={deal.altBookingUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="flex w-full items-center justify-center gap-1.5 rounded-md border border-border px-4 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
              >
                {deal.airlineCode
                  ? `ou direto na ${airlineDisplayName(deal.airlineCode)}`
                  : 'ou site da companhia aérea'}
                <svg width="10" height="10" viewBox="0 0 14 14" fill="none" aria-hidden>
                  <path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </a>
            )}

            {/* Freshness disclaimer */}
            <p className="text-center text-[11px] text-muted-foreground">
              {deal.tripType === 'ROUND_TRIP' && deal.returnBookingUrl
                ? 'Reservar cada trecho separadamente · preço total combinado'
                : deal.fetchedAt
                  ? `Verificado ${formatAge(deal.fetchedAt)} · confirme antes de comprar`
                  : 'Confirme disponibilidade antes de comprar'}
            </p>
          </div>
        )}
      </article>
  )
}
