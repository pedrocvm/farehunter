'use client'

import { ScoreBadge } from '@/components/score-badge'
import { DealStatusBadge } from '@/components/deal-status-badge'
import { useCurrency } from '@/contexts/currency-context'
import type { Deal } from '@/components/deal-card'

// Componente puramente de exibição — sem navegação.
// Usado tanto na página completa /deals/[id] quanto no modal.

export function formatDateTime(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatDuration(duration: Deal['duration']): string | null {
  if (duration == null) return null
  if (typeof duration === 'number') {
    const h = Math.floor(duration / 60)
    const m = duration % 60
    return m === 0 ? `${h}h` : `${h}h${m}m`
  }
  return duration
}

// --- Sub-componentes ---

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-3 last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm font-medium">{value}</span>
    </div>
  )
}

function ScoreBar({ score }: { score: number }) {
  const pct = Math.min(100, Math.max(0, score))
  let bar = 'bg-red-400'
  if (pct >= 90) bar = 'bg-emerald-500'
  else if (pct >= 75) bar = 'bg-green-400'
  else if (pct >= 60) bar = 'bg-yellow-400'
  else if (pct >= 40) bar = 'bg-slate-400'

  return (
    <div className="flex items-center gap-3">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-8 text-right text-xs font-bold tabular-nums">{pct}</span>
    </div>
  )
}

function ScoreSection({ deal }: { deal: Deal }) {
  const rows: { label: string; score?: number }[] = [
    { label: 'Oportunidade', ...(deal.opportunityScore !== undefined && { score: deal.opportunityScore }) },
    { label: 'Confiança',    ...(deal.confidenceScore !== undefined && { score: deal.confidenceScore }) },
    { label: 'Fit pessoal',  ...(deal.personalFitScore !== undefined && { score: deal.personalFitScore }) },
  ]
  const visible = rows.filter((r) => r.score != null)
  if (visible.length === 0) return null

  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <h2 className="mb-4 text-sm font-semibold">Qualidade da oferta</h2>
      <div className="space-y-4">
        {visible.map(({ label, score }) => (
          <div key={label} className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">{label}</span>
              <ScoreBadge score={score!} />
            </div>
            <ScoreBar score={score!} />
          </div>
        ))}
      </div>
    </div>
  )
}

// --- Componente principal ---

export function DealDetail({ deal }: { deal: Deal }) {
  const { formatPrice } = useCurrency()
  const duration = formatDuration(deal.duration)

  return (
    <div className="space-y-4">
      {/* Cabeçalho: rota + status */}
      <div className="rounded-lg border border-border bg-card p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-3 text-2xl font-bold tracking-tight">
            <span className="flex flex-col leading-tight">
              <span>{deal.originCity ?? deal.origin}</span>
              {deal.originCity && (
                <span className="text-sm font-normal text-muted-foreground">{deal.origin}</span>
              )}
            </span>
            <span className="text-muted-foreground">→</span>
            <span className="flex flex-col leading-tight">
              <span>{deal.destinationCity ?? deal.destination}</span>
              {deal.destinationCity && (
                <span className="text-sm font-normal text-muted-foreground">{deal.destination}</span>
              )}
            </span>
          </h2>
          {deal.status && <DealStatusBadge status={deal.status} />}
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <div>
            <div className="text-4xl font-extrabold tracking-tight">
              {formatPrice(deal.price, deal.currency ?? 'USD')}
            </div>
            {deal.cabinClass && (
              <span className="mt-1 inline-block rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                {deal.cabinClass}
              </span>
            )}
          </div>

          {deal.bookingUrl && (
            <a
              href={deal.bookingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Ver preço e comprar
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
                <path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </a>
          )}
        </div>

        {deal.bookingUrl && (deal.status === 'CANDIDATE' || deal.status === 'UNVERIFIED') && (
          <p className="mt-2 text-xs text-muted-foreground">
            ⚠ Tarifa ainda por verificar. Clique em "Ver preço e comprar" para confirmar o valor atual no site parceiro.
          </p>
        )}
        {deal.bookingUrl && deal.status === 'STALE' && (
          <p className="mt-2 text-xs text-amber-700">
            ⚠ Tarifa desactualizada — não confirmada na fonte há mais de 6h. O preço pode ter mudado.
          </p>
        )}
        {deal.bookingUrl && deal.status === 'INCONSISTENT' && (
          <p className="mt-2 text-xs text-orange-700">
            ⚠ O preço mudou ≥10% desde a última verificação. Confirme no site parceiro antes de comprar.
          </p>
        )}
      </div>

      {/* Detalhes */}
      <div className="rounded-lg border border-border bg-card p-5">
        <h2 className="mb-2 text-sm font-semibold">Detalhes da viagem</h2>
        <InfoRow label="Companhia" value={deal.airline} />
        <InfoRow label="Ida"       value={formatDateTime(deal.departureAt)} />
        <InfoRow
          label="Volta"
          value={deal.returnAt ? formatDateTime(deal.returnAt) : '— (somente ida)'}
        />
        <InfoRow
          label="Escalas"
          value={
            deal.stops === 0
              ? 'Voo direto'
              : `${deal.stops} ${deal.stops === 1 ? 'escala' : 'escalas'}`
          }
        />
        {duration && <InfoRow label="Duração"  value={duration} />}
        {deal.baggage && <InfoRow label="Bagagem" value={deal.baggage} />}
      </div>

      {/* Scores */}
      <ScoreSection deal={deal} />
    </div>
  )
}
