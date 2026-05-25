import Link from 'next/link'
import { Suspense } from 'react'
import { getDealsFromDb, getRoundTripDealsFromDb } from '@/lib/db-data'
import { liveSearch }     from '@/lib/live-search'
import { DealCard }       from '@/components/deal-card'
import { getAirportsByCode } from '@/lib/airport-data'
import { COUNTRY_PT }     from '@/lib/country-names'
import type { Deal }      from '@/lib/types'

// Country-value prefix used by AirportCombobox ("_country_BR")
const COUNTRY_PREFIX = '_country_'
function isCountryValue(v: string) { return v.startsWith(COUNTRY_PREFIX) }
function countryLabel(v: string)   {
  const cc = v.slice(COUNTRY_PREFIX.length).toUpperCase()
  return COUNTRY_PT[cc] ?? cc
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
  })
}

function modeLabel(mode: string | undefined): string {
  if (mode === 'flexible') return 'Flexível'
  if (mode === 'anywhere') return 'Qualquer destino'
  return 'Exata'
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
      {children}
    </span>
  )
}

function DealGrid({ deals }: { deals: Deal[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {deals.map((deal) => (
        <DealCard key={deal.id} deal={deal} />
      ))}
    </div>
  )
}

// ─── Live-search results (streamed via Suspense) ───────────────────────────────

interface LiveResultsProps {
  origin:        string
  destination:   string
  departureFrom: string
  departureTo:   string
  returnFrom:    string
  returnTo:      string
  cachedIds:     Set<string>
  /** When true, the cached section above is already showing round-trip pairings;
   *  hide live one-way fares to avoid mixing trip types in the same view. */
  wantsRoundTrip: boolean
}

async function LiveResults({
  origin, destination, departureFrom, departureTo, returnFrom, returnTo, cachedIds, wantsRoundTrip,
}: LiveResultsProps) {
  const result = await liveSearch({
    origin,
    ...(destination && { destination }),
    departureFrom: departureFrom || new Date().toISOString().slice(0, 10),
    ...(departureTo && { departureTo }),
    ...(returnFrom  && { returnFrom }),
    ...(returnTo    && { returnTo }),
  })

  // Route not served by any current scraper (e.g. Brazil — needs TAP adapter)
  if (result.noDataReason === 'route_not_served') {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-5 py-4 dark:border-amber-800 dark:bg-amber-950/30">
        <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
          Scraper em desenvolvimento para esta rota
        </p>
        <p className="mt-1 text-sm text-amber-700 dark:text-amber-400">
          A rota {origin} → {destination} é operada por companhias como a TAP Air Portugal, que protege
          os seus dados contra acesso automático. Estamos a construir um scraper dedicado para estes voos.
        </p>
        <p className="mt-2 text-xs text-amber-600 dark:text-amber-500">
          Enquanto isso, use o Skyscanner ou o Google Flights para encontrar o melhor preço nesta rota.
        </p>
      </div>
    )
  }

  // Only show deals not already in the cached set (avoid duplication).
  // When the user wants round-trips, filter out one-way live results — the
  // cached section above already paired them into virtual ROUND_TRIP cards.
  const newDeals = result.deals
    .filter((d) => !cachedIds.has(d.id))
    .filter((d) => !wantsRoundTrip || d.tripType === 'ROUND_TRIP')

  if (newDeals.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {result.fromCache
          ? 'Nenhum resultado ao vivo encontrado para esta rota.'
          : `${result.liveCount} tarifa${result.liveCount !== 1 ? 's' : ''} verificada${result.liveCount !== 1 ? 's' : ''} — já exibida${result.liveCount !== 1 ? 's' : ''} acima.`}
      </p>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 rounded-full bg-emerald-500" />
        <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
          {result.liveCount} tarifa{result.liveCount !== 1 ? 's' : ''} ao vivo encontrada{result.liveCount !== 1 ? 's' : ''}
        </p>
      </div>
      <DealGrid deals={newDeals} />
    </div>
  )
}

function LiveResultsSkeleton() {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
        <p className="text-sm text-muted-foreground animate-pulse">
          Buscando preços ao vivo…
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-52 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
    </div>
  )
}

function EmptyState({ origin, destination, backHref }: { origin: string; destination?: string; backHref: string }) {
  return (
    <div className="flex flex-col items-center gap-5 rounded-lg border border-border bg-card px-6 py-14 text-center shadow-sm">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted text-2xl">
        🔍
      </div>
      <div className="space-y-1">
        <p className="text-base font-semibold">Nenhuma oferta encontrada</p>
        <p className="text-sm text-muted-foreground">
          {destination
            ? `Não encontramos tarifas de ${origin} para ${destination}.`
            : `Não encontramos tarifas partindo de ${origin}.`}
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Tente datas diferentes ou explore outras rotas.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href={backHref} className="rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90">
          Modificar busca
        </Link>
        <Link href="/" className="rounded-md border border-border px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted">
          Ver todas as ofertas
        </Link>
      </div>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function SearchResultsPage({ searchParams }: Props) {
  const params = await searchParams

  function p(key: string): string { return (Array.isArray(params[key]) ? params[key][0] : params[key]) ?? '' }

  const origin        = p('origin')
  // Sanitise destination: country values ("_country_BR") aren't valid IATA codes.
  // Keep for display purposes but strip for DB/live-search queries.
  const destinationRaw = p('destination')
  const destination    = isCountryValue(destinationRaw) ? '' : destinationRaw
  const destinationDisplay = isCountryValue(destinationRaw) ? countryLabel(destinationRaw) : destinationRaw
  const mode          = p('mode') || 'exact'

  // Clamp date inputs to today onwards — past dates are silently rejected
  // (otherwise `departureAt >= 2020-01-01` matches every fare in the DB).
  const todayYMD       = new Date().toISOString().slice(0, 10)
  const clampDate      = (d: string) => (d && d < todayYMD ? todayYMD : d)
  const departureFromRaw = p('departureFrom')
  const departureToRaw   = p('departureTo')
  const returnFromRaw    = p('returnFrom')
  const returnToRaw      = p('returnTo')
  const dateWasClamped =
    (departureFromRaw && departureFromRaw < todayYMD) ||
    (departureToRaw   && departureToRaw   < todayYMD) ||
    (returnFromRaw    && returnFromRaw    < todayYMD) ||
    (returnToRaw      && returnToRaw      < todayYMD)
  const departureFrom = clampDate(departureFromRaw)
  const departureTo   = clampDate(departureToRaw)
  const returnFrom    = clampDate(returnFromRaw)
  const returnTo      = clampDate(returnToRaw)

  const cabinClass    = p('cabinClass') || 'Economy'
  const passengers    = Number(p('passengers') || '1')
  const oneWay        = p('oneWay') === 'true'

  const backParams = new URLSearchParams({
    mode, origin,
    ...(destination && { destination }),
    ...(departureFrom && mode !== 'flexible' && { departureDate: departureFrom }),
    ...(returnFrom    && { returnDate: returnFrom }),
    ...(oneWay        && { oneWay: 'true' }),
    ...(mode === 'flexible' && departureFrom && { dateRangeStart: departureFrom }),
    ...(mode === 'flexible' && departureTo   && { dateRangeEnd:   departureTo }),
    cabinClass,
    passengers: String(passengers),
  })

  const codes     = [origin, destination].filter(Boolean)
  const airportMap = await getAirportsByCode(codes).catch(() => new Map())
  const originName      = airportMap.get(origin)?.city ?? origin
  const destinationName = destinationDisplay
    ? (airportMap.get(destination)?.city ?? destinationDisplay)
    : 'Qualquer destino'

  // ── Cached DB results (fast, show immediately) ─────────────────────────────
  // If the user wants a round trip (returnFrom present + not oneWay), pair the
  // outbound + return Ryanair one-way legs into virtual ROUND_TRIP deals.
  // Otherwise show individual fares (one-way mode or no return preference).
  const wantsRoundTrip = !oneWay && Boolean(returnFrom)

  let cachedDeals: Deal[]
  if (wantsRoundTrip) {
    cachedDeals = await getRoundTripDealsFromDb({
      ...(origin        && { origin }),
      ...(destination   && { destination }),
      ...(departureFrom && { departureFrom }),
      ...(departureTo   && { departureTo }),
      ...(returnFrom    && { returnFrom }),
      ...(returnTo      && { returnTo }),
    }).catch(() => [] as Deal[])
  } else {
    const dbFilters = {
      ...(origin        && { origin }),
      ...(destination   && { destination }),
      ...(departureFrom && { departureFrom }),
      ...(departureTo   && { departureTo }),
      ...(returnFrom    && { returnFrom }),
      ...(returnTo      && { returnTo }),
      limit: 100,
    }
    const dbResult = await getDealsFromDb(dbFilters).catch(() => ({ data: [] as Deal[], total: 0, limit: 100, offset: 0 }))
    cachedDeals = dbResult.data
  }
  const cachedIds   = new Set(cachedDeals.map((d) => d.id))

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-6">

      {/* Header */}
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
            <span>{destinationDisplay ? destinationName : 'Qualquer destino'}</span>
          </h1>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Chip>{modeLabel(mode)}</Chip>
            {departureFrom && (
              <Chip>
                {departureFrom === departureTo
                  ? fmtDate(departureFrom)
                  : `${fmtDate(departureFrom)} – ${fmtDate(departureTo)}`}
              </Chip>
            )}
            {returnFrom && !oneWay && <Chip>volta {fmtDate(returnFrom)}</Chip>}
            {oneWay && <Chip>somente ida</Chip>}
            <Chip>{cabinClass}</Chip>
            <Chip>{passengers} {passengers === 1 ? 'adulto' : 'adultos'}</Chip>
          </div>

          {dateWasClamped && (
            <p className="mt-2 text-xs text-amber-700">
              ⚠ Data passada detectada — busca ajustada para hoje em diante.
            </p>
          )}
        </div>
      </div>

      {/* ── Cached results ────────────────────────────────────────────────── */}
      {cachedDeals.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <p className="text-sm text-muted-foreground">
              {cachedDeals.length} oferta{cachedDeals.length !== 1 ? 's' : ''} em cache
            </p>
          </div>
          <DealGrid deals={cachedDeals} />
        </section>
      )}

      {/* ── Live results (streamed in via Suspense) ────────────────────────── */}
      {(origin || destination) && (
        <section className="space-y-4">
          {cachedDeals.length > 0 && (
            <div className="flex items-center gap-2">
              <div className="flex-1 border-t border-border" />
              <span className="text-xs font-medium text-muted-foreground px-2">Busca ao vivo</span>
              <div className="flex-1 border-t border-border" />
            </div>
          )}

          <Suspense fallback={<LiveResultsSkeleton />}>
            <LiveResults
              origin={origin}
              destination={destination}
              departureFrom={departureFrom || new Date().toISOString().slice(0, 10)}
              departureTo={departureTo}
              returnFrom={returnFrom}
              returnTo={returnTo}
              cachedIds={cachedIds}
              wantsRoundTrip={wantsRoundTrip}
            />
          </Suspense>
        </section>
      )}

      {/* ── Empty state (only if no cached AND no route to live-search) ────── */}
      {cachedDeals.length === 0 && !origin && !destination && (
        <EmptyState
          origin={originName}
          destination={destinationDisplay ? destinationName : undefined}
          backHref={`/search?${backParams.toString()}`}
        />
      )}
    </div>
  )
}
