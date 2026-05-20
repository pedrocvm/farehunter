import { Skeleton } from '@/components/ui/skeleton'

function PriceTargetCardSkeleton() {
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5 shadow-sm">
      {/* Cabeçalho: rota + badge status */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-6 w-10" />
          <Skeleton className="h-4 w-4 rounded-full" />
          <Skeleton className="h-6 w-10" />
        </div>
        <Skeleton className="h-6 w-24 rounded-full" />
      </div>

      {/* Grid de preços: alvo + menor encontrado */}
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1">
          <Skeleton className="h-3 w-14" />
          <Skeleton className="h-8 w-24" />
        </div>
        <div className="flex flex-col gap-1">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-8 w-24" />
        </div>
      </div>

      {/* Distância + barra de progresso */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-20" />
        </div>
        <Skeleton className="h-2 w-full rounded-full" />
        <Skeleton className="ml-auto h-3 w-16" />
      </div>

      {/* Rodapé: classe + botão */}
      <div className="flex items-center justify-between border-t border-border pt-3">
        <Skeleton className="h-5 w-16 rounded" />
        <Skeleton className="h-7 w-16 rounded-md" />
      </div>
    </div>
  )
}

export default function PriceTargetsLoading() {
  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="space-y-2">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-4 w-64" />
      </div>

      {/* Grid de cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <PriceTargetCardSkeleton key={i} />
        ))}
      </div>
    </div>
  )
}
