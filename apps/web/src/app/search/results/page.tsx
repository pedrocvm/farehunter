import Link from 'next/link'
import { getDealsFromDb } from '@/lib/db-data'
import { DealCard } from '@/components/deal-card'
import { getAirportsByCode } from '@/lib/airport-data'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function modeLabel(mode: string | undefined): string {
  if (mode === 'flexible') return 'Flexível'
  if (mode === 'anywhere') return 'Qualquer destino'
  return 'Exata'
}

// ─── Page ─────────────────────────────────────────────────────────────────────

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function SearchResultsPage({ searchParams }: Props) {
  const params = await searchParams

  function p(key: string): string | undefined {
    const v = params[key]
    return Array.isArray(v) ? v[0] : v
  }

  const origin        = p('origin')        ?? ''
  const destination   = p('destination')   ?? ''
  const mode          = p('mode')          ?? 'exact'
  const departureFrom = p('departureFrom') ?? ''
  const departureTo   = p('departureTo')   ?? ''
  const returnFrom    = p('returnFrom')    ?? ''
  const returnTo      = p('returnTo')      ?? ''
  const cabinClass    = p('cabinClass')    ?? 'Economy'
  const passengers    = Number(p('passengers') ?? '1')
  const oneWay        = p('oneWay') === 'true'

  // Build /search URL so "Modificar busca" restores the form state
  const backParams = new URLSearchParams({
    mode,
    origin,
    ...(destination && { destination }),
    ...(departureFrom && mode !== 'flexible' && { departureDate: departureFrom }),
    ...(returnFrom    && { returnDate: returnFrom }),
    ...(oneWay        && { oneWay: 'true' }),
    ...(mode === 'flexible' && departureFrom && { dateRangeStart: departureFrom }),
    ...(mode === 'flexible' && departureTo   && { dateRangeEnd:   departureTo }),
    cabinClass,
    passengers: String(passengers),
  })

  // Resolve airport names for the header
  const codes = [origin, destination].filter(Boolean)
  const airportMap = await getAirportsByCode(codes).catch(() => new Map())
  const originName      = airportMap.get(origin)?.city      ?? origin
  const destinationName = (airportMap.get(destination)?.city ?? destination) || 'Qualquer destino'

  // ── 1. Query with full filters (including dates) ───────────────────────────
  const strictFilters = {
    ...(origin      && { origin }),
    ...(destination && { destination }),
    ...(departureFrom && { departureFrom }),
    ...(departureTo   && { departureTo }),
    ...(returnFrom    && { returnFrom }),
    ...(returnTo      && { returnTo }),
    limit: 100,
  }

  const strictResult = await getDealsFromDb(strictFilters).catch(() => ({ data: [], total: 0, limit: 100, offset: 0 }))

  // ── 2. If no results with dates, fall back to route-only query ─────────────
  const hasDates = !!(departureFrom || departureTo)
  const isFallback = hasDates && strictResult.total === 0

  const displayResult = isFallback
    ? await getDealsFromDb({
        ...(origin      && { origin }),
        ...(destination && { destination }),
        limit: 50,
      }).catch(() => ({ data: [], total: 0, limit: 50, offset: 0 }))
    : strictResult

  const deals = displayResult.data
  const total = displayResult.total

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6">

      {/* Back + header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href={`/search?${backParams.toString()}`}
            className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
              <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            Modificar busca
          </Link>

          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight">
            <span>{originName}</span>
            <span className="text-muted-foreground">→</span>
            <span>{destination ? destinationName : 'Qualquer destino'}</span>
          </h1>

          {/* Search summary chips */}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Chip>{modeLabel(mode)}</Chip>
            {departureFrom && (
              <Chip>
                {departureFrom === departureTo
                  ? fmtDate(departureFrom)
                  : `${fmtDate(departureFrom)} – ${fmtDate(departureTo)}`}
              </Chip>
            )}
            {returnFrom && !oneWay && (
              <Chip>volta {fmtDate(returnFrom)}</Chip>
            )}
            {oneWay && <Chip>somente ida</Chip>}
            <Chip>{cabinClass}</Chip>
            <Chip>{passengers} {passengers === 1 ? 'adulto' : 'adultos'}</Chip>
          </div>
        </div>
      </div>

      {/* Fallback notice */}
      {isFallback && total > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-800 dark:bg-amber-950/30">
          <span className="mt-0.5 shrink-0 text-base">📅</span>
          <p className="text-sm text-amber-800 dark:text-amber-300">
            Não encontramos tarifas para as datas selecionadas. A base de dados é
            atualizada periodicamente — abaixo estão os <strong>melhores preços disponíveis</strong> para
            esta rota.
          </p>
        </div>
      )}

      {/* Results count */}
      {total > 0 && (
        <p className="text-sm text-muted-foreground">
          {isFallback
            ? `${total} oferta${total !== 1 ? 's' : ''} disponível${total !== 1 ? 'eis' : ''} para esta rota`
            : `${total} oferta${total !== 1 ? 's' : ''} encontrada${total !== 1 ? 's' : ''}`}
        </p>
      )}

      {/* Deal grid */}
      {deals.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {deals.map((deal) => (
            <DealCard key={deal.id} deal={deal} />
          ))}
        </div>
      ) : (
        <EmptyState
          origin={originName}
          destination={destination ? destinationName : undefined}
          backHref={`/search?${backParams.toString()}`}
        />
      )}
    </div>
  )
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
      {children}
    </span>
  )
}

function EmptyState({
  origin,
  destination,
  backHref,
}: {
  origin: string
  destination?: string
  backHref: string
}) {
  return (
    <div className="flex flex-col items-center gap-5 rounded-lg border border-border bg-card px-6 py-14 text-center shadow-sm">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted text-2xl">
        🔍
      </div>
      <div className="space-y-1">
        <p className="text-base font-semibold">Nenhuma oferta encontrada</p>
        <p className="text-sm text-muted-foreground">
          {destination
            ? `Não há tarifas disponíveis de ${origin} para ${destination} na base de dados atual.`
            : `Não há tarifas saindo de ${origin} na base de dados atual.`}
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          A base é atualizada automaticamente. Tente datas diferentes ou explore outras rotas.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Link
          href={backHref}
          className="rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Modificar busca
        </Link>
        <Link
          href="/"
          className="rounded-md border border-border px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
        >
          Ver todas as ofertas
        </Link>
      </div>
    </div>
  )
}
