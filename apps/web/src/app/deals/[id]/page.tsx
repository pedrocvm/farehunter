import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getDealById } from '@/lib/data'
import { ScoreBadge } from '@/components/score-badge'
import { DealStatusBadge } from '@/components/deal-status-badge'
import { ClientPrice } from '@/components/client-price'
import { airlineDisplayName } from '@/lib/booking-urls'
import type { Deal } from '@/lib/types'

function formatDateTime(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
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

// --- Sub-componentes da pagina ---

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-3 last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm font-medium">{value}</span>
    </div>
  )
}

// Barra visual de score (0–100)
function ScoreBar({ score }: { score: number }) {
  const pct = Math.min(100, Math.max(0, score))
  let barColor = 'bg-red-400'
  if (pct >= 90) barColor = 'bg-emerald-500'
  else if (pct >= 75) barColor = 'bg-green-400'
  else if (pct >= 60) barColor = 'bg-yellow-400'
  else if (pct >= 40) barColor = 'bg-slate-400'

  return (
    <div className="flex items-center gap-3">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="w-8 text-right text-xs font-bold tabular-nums">{pct}</span>
    </div>
  )
}

function ScoreSection({ deal }: { deal: Deal }) {
  const scores: { label: string; score?: number }[] = [
    { label: 'Oportunidade', ...(deal.opportunityScore !== undefined && { score: deal.opportunityScore }) },
    { label: 'Confiança', ...(deal.confidenceScore !== undefined && { score: deal.confidenceScore }) },
    { label: 'Fit pessoal', ...(deal.personalFitScore !== undefined && { score: deal.personalFitScore }) },
  ]

  const visible = scores.filter((s) => s.score != null)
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

// --- Pagina ---

export default async function DealDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const deal = await getDealById(id)

  if (!deal) notFound()

  const duration = formatDuration(deal.duration)

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        ← Voltar para ofertas
      </Link>

      <div className="rounded-lg border border-border bg-card p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <span>{deal.origin}</span>
            <span className="text-muted-foreground">→</span>
            <span>{deal.destination}</span>
          </h1>
          {deal.status && <DealStatusBadge status={deal.status} />}
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-4xl font-extrabold tracking-tight">
              <ClientPrice price={deal.price} currency={deal.currency} />
            </div>
            {deal.cabinClass && (
              <span className="mt-2 inline-block rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                {deal.cabinClass}
              </span>
            )}
          </div>

          {/* Primary booking CTA */}
          {deal.bookingUrl && (
            <a
              href={deal.bookingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              {deal.source === 'ryanair' ? 'Reservar no Ryanair'
                : deal.source === 'wizzair' ? 'Reservar na Wizz Air'
                : deal.source === 'tap' ? 'Reservar na TAP'
                : 'Buscar no Skyscanner'}
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
                <path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </a>
          )}
        </div>

        {/* Secondary direct-airline link (only when source isn't already the airline) */}
        {deal.altBookingUrl && deal.source !== 'ryanair' && (
          <a
            href={deal.altBookingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            {deal.airlineCode
              ? `ou direto na ${airlineDisplayName(deal.airlineCode)}`
              : 'ou site da companhia aérea'}
            <svg width="10" height="10" viewBox="0 0 14 14" fill="none" aria-hidden>
              <path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </a>
        )}

        {/* Lifecycle-aware warnings */}
        {deal.bookingUrl && (deal.status === 'CANDIDATE' || deal.status === 'UNVERIFIED') && (
          <p className="mt-3 text-xs text-muted-foreground">
            ⚠ Tarifa ainda por verificar na fonte. Confirme o valor antes de comprar.
          </p>
        )}
        {deal.bookingUrl && deal.status === 'STALE' && (
          <p className="mt-3 text-xs text-amber-700">
            ⚠ Tarifa desactualizada — não confirmada na fonte há mais de 6h. O preço pode ter mudado.
          </p>
        )}
        {deal.bookingUrl && deal.status === 'INCONSISTENT' && (
          <p className="mt-3 text-xs text-orange-700">
            ⚠ O preço mudou ≥10% desde a última verificação. Confirme no site parceiro antes de comprar.
          </p>
        )}
        {deal.bookingUrl && deal.status === 'EXPIRED' && (
          <p className="mt-3 text-xs text-slate-500">
            ⚠ Esta tarifa já expirou na fonte. O link pode não funcionar ou levar a outro preço.
          </p>
        )}
      </div>

      <div className="rounded-lg border border-border bg-card p-5">
        <h2 className="mb-2 text-sm font-semibold">Detalhes da viagem</h2>
        <div>
          <InfoRow label="Companhia" value={deal.airline} />
          <InfoRow label="Ida" value={formatDateTime(deal.departureAt)} />
          <InfoRow
            label="Volta"
            value={deal.returnAt ? formatDateTime(deal.returnAt) : '—  (somente ida)'}
          />
          <InfoRow
            label="Escalas"
            value={
              deal.stops === 0
                ? 'Voo direto'
                : `${deal.stops} ${deal.stops === 1 ? 'escala' : 'escalas'}`
            }
          />
          {duration && <InfoRow label="Duração" value={duration} />}
          {deal.baggage && <InfoRow label="Bagagem" value={deal.baggage} />}
        </div>
      </div>

      <ScoreSection deal={deal} />
    </div>
  )
}
