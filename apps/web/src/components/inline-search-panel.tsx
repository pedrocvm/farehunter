'use client'

import { useState, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { AdvancedSearchForm } from '@/components/advanced-search-form'
import type { FormState } from '@/components/advanced-search-form'
import type { SearchParams } from '@/lib/search-schema'
import { cn } from '@/lib/utils'

// ─── Conversão: params da URL de resultados → estado do formulário ─────────────
//
// A URL de resultados usa nomes diferentes dos campos do formulário:
//   departureFrom / departureTo  →  departureDate / dateRangeStart + dateRangeEnd
//   returnFrom                   →  returnDate
//
// Esta função faz o mapeamento inverso.

function resultsParamsToFormState(sp: URLSearchParams): Partial<FormState> {
  const mode           = (sp.get('mode') ?? 'exact') as FormState['mode']
  const origin         = sp.get('origin')      ?? ''
  const destination    = sp.get('destination') ?? ''
  const departureFrom  = sp.get('departureFrom') ?? ''
  const departureTo    = sp.get('departureTo')   ?? ''
  const returnFrom     = sp.get('returnFrom')    ?? ''
  const oneWay         = sp.get('oneWay') === 'true' ? 'true' : ''
  const cabinClass     = sp.get('cabinClass')   ?? 'Economy'
  const passengers     = sp.get('passengers')   ?? '1'
  const minDays        = sp.get('minDays')      ?? '3'
  const maxDays        = sp.get('maxDays')      ?? '10'

  return {
    mode,
    origin,
    destination,
    cabinClass,
    passengers,
    oneWay,
    minDays,
    maxDays,
    // Exact / anywhere: departureFrom é a data única de partida
    departureDate:  mode !== 'flexible' ? departureFrom : '',
    returnDate:     mode !== 'flexible' ? returnFrom    : '',
    // Flexible: departureFrom / departureTo formam o intervalo
    dateRangeStart: mode === 'flexible' ? departureFrom : '',
    dateRangeEnd:   mode === 'flexible' ? departureTo   : '',
  }
}

// ─── Lógica de submit (igual ao SearchPageClient) ─────────────────────────────

function buildResultsUrl(params: SearchParams): string {
  const qs = new URLSearchParams()
  qs.set('mode',       params.mode)
  qs.set('origin',     params.origin)
  if (params.destination) qs.set('destination', params.destination)
  qs.set('cabinClass', params.cabinClass)
  qs.set('passengers', String(params.passengers))

  if (params.mode === 'exact' || params.mode === 'anywhere') {
    qs.set('departureFrom', params.departureDate)
    qs.set('departureTo',   params.departureDate)
    if (!params.oneWay && params.returnDate) {
      qs.set('returnFrom', params.returnDate)
      qs.set('returnTo',   params.returnDate)
    }
    if (params.oneWay) qs.set('oneWay', 'true')
  } else if (params.mode === 'flexible') {
    qs.set('departureFrom', params.dateRangeStart)
    qs.set('departureTo',   params.dateRangeEnd)
    qs.set('minDays', String(params.minDays))
    qs.set('maxDays', String(params.maxDays))
  }

  return `/search/results?${qs.toString()}`
}

// ─── Inner component (precisa de Suspense por causa do useSearchParams) ────────

function InlineSearchPanelInner() {
  const sp     = useSearchParams()
  const router = useRouter()
  const [open, setOpen] = useState(false)

  const initialValues = resultsParamsToFormState(sp)

  function handleSearch(params: SearchParams) {
    router.push(buildResultsUrl(params))
    setOpen(false)
  }

  return (
    <div className="w-full">
      {/* Botão de toggle — substituiu o link "Modificar busca" */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'inline-flex items-center gap-1.5 text-sm transition-colors',
          open
            ? 'text-foreground'
            : 'text-muted-foreground hover:text-foreground',
        )}
        aria-expanded={open}
      >
        {open ? (
          <>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
              <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            Fechar busca
          </>
        ) : (
          <>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
              <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            Modificar busca
          </>
        )}
      </button>

      {/* Painel expansível com o formulário pré-preenchido */}
      {open && (
        <div className="mt-4 rounded-xl border border-border bg-card p-5 shadow-sm">
          <AdvancedSearchForm
            initialValues={initialValues}
            onSearch={handleSearch}
          />
        </div>
      )}
    </div>
  )
}

// ─── Exportação pública (envolve em Suspense para o useSearchParams) ──────────

export function InlineSearchPanel() {
  return (
    <Suspense
      fallback={
        <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
            <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          Modificar busca
        </span>
      }
    >
      <InlineSearchPanelInner />
    </Suspense>
  )
}
