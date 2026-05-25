import { Suspense } from 'react'
import { getRoundTripDeals, getOneWayDeals } from '@/lib/data'
import { DashboardClient } from '@/components/dashboard-client'

export const dynamic = 'force-dynamic'

interface Props {
  searchParams: Promise<{ oneway?: string }>
}

export default async function DashboardPage({ searchParams }: Props) {
  const params  = await searchParams
  const oneWay  = params.oneway === '1'
  const deals   = oneWay ? await getOneWayDeals() : await getRoundTripDeals()

  return (
    <div className="space-y-2">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Ofertas em destaque</h2>
        <p className="text-sm text-muted-foreground">
          Oportunidades detectadas pelo radar — atualizadas em tempo real.
        </p>
      </div>

      {/* Suspense é obrigatório no App Router quando o filho usa useSearchParams() */}
      <Suspense>
        <DashboardClient deals={deals} oneWay={oneWay} />
      </Suspense>
    </div>
  )
}
