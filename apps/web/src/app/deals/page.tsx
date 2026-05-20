import { Suspense } from 'react'
import { getDeals } from '@/lib/data'
import { DashboardClient } from '@/components/dashboard-client'

export const dynamic = 'force-dynamic'

export default async function DealsPage() {
  const deals = await getDeals()

  return (
    <div className="space-y-2">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Ofertas disponíveis</h2>
        <p className="text-sm text-muted-foreground">
          Todas as oportunidades detectadas pelo radar.
        </p>
      </div>

      <Suspense>
        <DashboardClient deals={deals} />
      </Suspense>
    </div>
  )
}
