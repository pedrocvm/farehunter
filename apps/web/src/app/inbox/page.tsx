import { getDealsFromDb } from '@/lib/db-data'
import { InboxClient } from '@/components/inbox-client'
import type { InboxDeal } from '@/lib/inbox-data'

export const dynamic = 'force-dynamic'

export default async function InboxPage() {
  const page = await getDealsFromDb({ limit: 300 })

  // Cast to InboxDeal — favorited / ignored are applied client-side from localStorage
  const deals: InboxDeal[] = page.data.map((d) => ({ ...d, favorited: false, ignored: false }))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Inbox</h1>
        <p className="text-sm text-muted-foreground">
          Acompanhe as oportunidades detectadas pelo radar, organizadas por categoria.
        </p>
      </div>

      <InboxClient deals={deals} />
    </div>
  )
}
