import { Skeleton } from '@/components/ui/skeleton'

// Skeleton de um DealCard — dimensões espelham o componente real para evitar
// layout shift quando o conteúdo chegar.
function DealCardSkeleton() {
  return (
    <div className="flex h-full flex-col gap-3 rounded-lg border border-border bg-card p-5 shadow-sm">
      {/* Cabeçalho: rota + badge */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-6 w-10" />
          <Skeleton className="h-4 w-4 rounded-full" />
          <Skeleton className="h-6 w-10" />
        </div>
        <Skeleton className="h-6 w-24 rounded-full" />
      </div>

      {/* Preço */}
      <div className="flex items-baseline gap-2">
        <Skeleton className="h-9 w-32" />
        <Skeleton className="h-5 w-16 rounded" />
      </div>

      {/* Linha secundária: companhia · escalas · duração */}
      <Skeleton className="h-4 w-48" />

      {/* Datas */}
      <div className="flex items-center gap-2">
        <Skeleton className="h-7 w-16 rounded-md" />
        <Skeleton className="h-4 w-3" />
        <Skeleton className="h-7 w-16 rounded-md" />
      </div>

      {/* Scores */}
      <div className="mt-auto flex gap-1.5 border-t border-border pt-3">
        <Skeleton className="h-6 w-24 rounded-full" />
        <Skeleton className="h-6 w-20 rounded-full" />
        <Skeleton className="h-6 w-16 rounded-full" />
      </div>
    </div>
  )
}

export default function DashboardLoading() {
  return (
    <section className="space-y-6">
      {/* Cabeçalho da página */}
      <div className="space-y-2">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-4 w-72" />
      </div>

      {/* Painel de filtros */}
      <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
        <div className="mb-3 flex items-center gap-2">
          <Skeleton className="h-4 w-12" />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex flex-col gap-1">
              <Skeleton className="h-3 w-14" />
              <Skeleton className="h-8 w-full rounded-md" />
            </div>
          ))}
        </div>
      </div>

      {/* Grid de cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <DealCardSkeleton key={i} />
        ))}
      </div>
    </section>
  )
}
