'use client'

import { Suspense } from 'react'
import { useRouter } from 'next/navigation'
import { AdvancedSearchForm } from '@/components/advanced-search-form'
import type { SearchParams } from '@/lib/search-schema'

// Quando o utilizador submete o formulário, construímos a URL de resultados
// com os parâmetros de busca e redirecionamos para /search/results.
// Não há chamada assíncrona — os resultados são renderizados server-side
// diretamente a partir da BD com os filtros aplicados.

export function SearchPageClient() {
  const router = useRouter()

  function handleSearch(params: SearchParams) {
    const qs = new URLSearchParams()
    qs.set('mode', params.mode)
    qs.set('origin', params.origin)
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

    router.push(`/search/results?${qs.toString()}`)
  }

  return (
    <Suspense>
      <AdvancedSearchForm onSearch={handleSearch} />
    </Suspense>
  )
}
