import { getWatchlistsFromDb, getDemoUserId } from '@/lib/watchlist-db'
import { getWatchlists } from '@/lib/watchlist-data'
import { WatchlistsClient } from '@/components/watchlists-client'

export const dynamic = 'force-dynamic'

export default async function WatchlistsPage() {
  const userId = process.env['DATABASE_URL'] ? await getDemoUserId() : null
  const watchlists = userId
    ? await getWatchlistsFromDb(userId)
    : await getWatchlists() // mock fallback

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Watchlists</h2>
        <p className="text-sm text-muted-foreground">
          Rotas monitoradas pelo radar — você é notificado quando surgir uma oferta.
        </p>
      </div>

      <WatchlistsClient initial={watchlists} />
    </div>
  )
}
