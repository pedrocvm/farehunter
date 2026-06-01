'use client'

import { Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { AdvancedSearchForm } from '@/components/advanced-search-form'
import type { FormState } from '@/components/advanced-search-form'
import type { SearchParams } from '@/lib/search-schema'

function resultsParamsToFormState(sp: URLSearchParams): Partial<FormState> {
  const mode = (sp.get('mode') ?? 'exact') as FormState['mode']
  const origin = sp.get('origin') ?? ''
  const destination = sp.get('destination') ?? ''
  const departureFrom = sp.get('departureFrom') ?? ''
  const departureTo = sp.get('departureTo') ?? ''
  const returnFrom = sp.get('returnFrom') ?? ''
  const oneWay = sp.get('oneWay') === 'true' ? 'true' : ''
  const cabinClass = sp.get('cabinClass') ?? 'Economy'
  const passengers = sp.get('passengers') ?? '1'
  const minDays = sp.get('minDays') ?? '3'
  const maxDays = sp.get('maxDays') ?? '10'

  return {
    mode,
    origin,
    destination,
    cabinClass,
    passengers,
    oneWay,
    minDays,
    maxDays,
    departureDate: mode !== 'flexible' ? departureFrom : '',
    returnDate: mode !== 'flexible' ? returnFrom : '',
    dateRangeStart: mode === 'flexible' ? departureFrom : '',
    dateRangeEnd: mode === 'flexible' ? departureTo : '',
  }
}

function buildResultsUrl(params: SearchParams): string {
  const qs = new URLSearchParams()
  qs.set('mode', params.mode)
  qs.set('origin', params.origin)
  if (params.destination) qs.set('destination', params.destination)
  qs.set('cabinClass', params.cabinClass)
  qs.set('passengers', String(params.passengers))

  if (params.mode === 'exact' || params.mode === 'anywhere') {
    qs.set('departureFrom', params.departureDate)
    qs.set('departureTo', params.departureDate)
    if (!params.oneWay && params.returnDate) {
      qs.set('returnFrom', params.returnDate)
      qs.set('returnTo', params.returnDate)
    }
    if (params.oneWay) qs.set('oneWay', 'true')
  } else if (params.mode === 'flexible') {
    qs.set('departureFrom', params.dateRangeStart)
    qs.set('departureTo', params.dateRangeEnd)
    qs.set('minDays', String(params.minDays))
    qs.set('maxDays', String(params.maxDays))
  }

  return `/search/results?${qs.toString()}`
}

function InlineSearchPanelInner() {
  const sp = useSearchParams()
  const router = useRouter()
  const initialValues = resultsParamsToFormState(sp)

  function handleSearch(params: SearchParams) {
    router.push(buildResultsUrl(params))
  }

  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <AdvancedSearchForm initialValues={initialValues} onSearch={handleSearch} />
    </div>
  )
}

function InlineSearchPanelFallback() {
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/40 p-1">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-10 animate-pulse rounded-md bg-muted" />
        ))}
      </div>
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-10 animate-pulse rounded-md bg-muted" />
        ))}
      </div>
      <div className="mt-6 h-11 animate-pulse rounded-md bg-muted" />
    </div>
  )
}

export function InlineSearchPanel() {
  return (
    <Suspense fallback={<InlineSearchPanelFallback />}>
      <InlineSearchPanelInner />
    </Suspense>
  )
}
