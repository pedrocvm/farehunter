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

// --- Why good deal ---

type FactorSentiment = 'positive' | 'neutral' | 'negative'

type Factor = {
  label:     string
  detail:    string
  sentiment: FactorSentiment
}

// Estima o preço "típico" de mercado a partir do opportunityScore.
// Não é scoring real — serve apenas para mostrar uma referência visual.
function estimateTypicalPrice(price: number, score?: number): number {
  if (score == null) return price
  if (score >= 90) return Math.round(price * 1.65)
  if (score >= 80) return Math.round(price * 1.45)
  if (score >= 70) return Math.round(price * 1.28)
  if (score >= 60) return Math.round(price * 1.12)
  return Math.round(price * 1.04)
}

function buildFactors(deal: Deal, formatPrice: (v: number, c: string) => string): Factor[] {
  const factors: Factor[] = []
  const currency = deal.currency ?? 'BRL'

  // 1. Preço vs típico
  const typical   = estimateTypicalPrice(deal.price, deal.opportunityScore)
  const discountPct = Math.round(((typical - deal.price) / typical) * 100)
  if (discountPct >= 20) {
    factors.push({
      label:    'Preço',
      detail:   `${discountPct}% abaixo do preço típico (${formatPrice(typical, currency)})`,
      sentiment: 'positive',
    })
  } else if (discountPct >= 8) {
    factors.push({
      label:    'Preço',
      detail:   `Ligeiramente abaixo do preço típico (${formatPrice(typical, currency)})`,
      sentiment: 'neutral',
    })
  } else {
    factors.push({
      label:    'Preço',
      detail:   'Próximo ao preço médio de mercado',
      sentiment: 'negative',
    })
  }

  // 2. Escalas
  if (deal.stops === 0) {
    factors.push({ label: 'Escalas', detail: 'Voo direto — sem conexões',        sentiment: 'positive' })
  } else if (deal.stops === 1) {
    factors.push({ label: 'Escalas', detail: '1 escala — aceitável',             sentiment: 'neutral'  })
  } else {
    factors.push({ label: 'Escalas', detail: `${deal.stops} escalas — viagem mais longa`, sentiment: 'negative' })
  }

  // 3. Duração
  if (deal.duration != null) {
    const mins = typeof deal.duration === 'number' ? deal.duration : parseInt(deal.duration, 10)
    const formatted = formatDuration(deal.duration)
    if (!isNaN(mins)) {
      if (mins <= 240) {
        factors.push({ label: 'Duração', detail: `${formatted} — voo rápido`,        sentiment: 'positive' })
      } else if (mins <= 600) {
        factors.push({ label: 'Duração', detail: `${formatted} — duração razoável`,   sentiment: 'neutral'  })
      } else {
        factors.push({ label: 'Duração', detail: `${formatted} — voo longo`,          sentiment: 'negative' })
      }
    }
  }

  // 4. Bagagem
  if (deal.baggage) {
    factors.push({ label: 'Bagagem', detail: `${deal.baggage} despachados incluídos`, sentiment: 'positive' })
  } else {
    factors.push({ label: 'Bagagem', detail: 'Sem bagagem despachada incluída',       sentiment: 'negative' })
  }

  // 5. Classe (só exibe quando é acima de Economy — é um diferencial positivo)
  if (deal.cabinClass && deal.cabinClass !== 'Economy') {
    factors.push({ label: 'Classe', detail: `${deal.cabinClass} — maior conforto`,    sentiment: 'positive' })
  }

  return factors
}

const SENTIMENT_STYLES: Record<FactorSentiment, { icon: string; bg: string; iconColor: string }> = {
  positive: { icon: '✓', bg: 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800', iconColor: 'text-emerald-600 dark:text-emerald-400' },
  neutral:  { icon: '~', bg: 'bg-yellow-50  border-yellow-200  dark:bg-yellow-950/30  dark:border-yellow-800',  iconColor: 'text-yellow-600  dark:text-yellow-400'  },
  negative: { icon: '✗', bg: 'bg-red-50     border-red-200     dark:bg-red-950/30     dark:border-red-800',     iconColor: 'text-red-500     dark:text-red-400'     },
}

function WhyGoodDeal({ deal }: { deal: Deal }) {
  const { formatPrice } = useCurrency()
  const factors = buildFactors(deal, formatPrice)

  // Seção só aparece quando há score de oportunidade ou pelo menos 3 fatores
  const hasScore = deal.opportunityScore != null
  if (!hasScore && factors.length < 3) return null

  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <h2 className="mb-1 text-sm font-semibold">Por que é uma boa oferta?</h2>
      <p className="mb-4 text-xs text-muted-foreground">
        Análise baseada nos atributos desta tarifa — não é uma recomendação financeira.
      </p>

      <ul className="space-y-2">
        {factors.map((f) => {
          const s = SENTIMENT_STYLES[f.sentiment]
          return (
            <li
              key={f.label}
              className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 ${s.bg}`}
            >
              {/* Ícone de sentimento */}
              <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${s.iconColor} border-current`}>
                {s.icon}
              </span>

              <div className="min-w-0">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {f.label}
                </span>
                <p className="text-sm">{f.detail}</p>
              </div>
            </li>
          )
        })}
      </ul>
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

      {/* Explicação */}
      <WhyGoodDeal deal={deal} />
    </div>
  )
}
