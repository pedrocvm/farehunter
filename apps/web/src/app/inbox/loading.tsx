import { Skeleton } from '@/components/ui/skeleton'

function InboxCardSkeleton() {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-sm">
      {/* Rota + badge */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-5 w-9" />
          <Skeleton className="h-4 w-4 rounded-full" />
          <Skeleton className="h-5 w-9" />
        </div>
        <Skeleton className="h-5 w-20 rounded-full" />
      </div>

      {/* Preço + score */}
      <div className="flex items-end justify-between gap-2">
        <div className="flex flex-col gap-1">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-3 w-36" />
        </div>
        <Skeleton className="h-7 w-20 rounded-full" />
      </div>

      {/* Datas */}
      <div className="flex items-center gap-3 border-t border-border pt-2">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-3 w-28" />
      </div>
    </div>
  )
}

export default function InboxLoading() {
  return (
    <section className="space-y-6">
      {/* Cabeçalho */}
      <div className="space-y-2">
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-4 w-80" />
      </div>

      {/* Barra de abas */}
      <div className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-muted/40 p-1">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-24 shrink-0 rounded-md" />
        ))}
      </div>

      {/* Grid de cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <InboxCardSkeleton key={i} />
        ))}
      </div>
    </section>
  )
}
