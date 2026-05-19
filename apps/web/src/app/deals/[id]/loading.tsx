import { Skeleton } from '@/components/ui/skeleton'

export default function DealDetailLoading() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Link voltar */}
      <Skeleton className="h-4 w-36" />

      {/* Card: cabeçalho da oferta */}
      <div className="rounded-lg border border-border bg-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Rota */}
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-12" />
            <Skeleton className="h-5 w-4" />
            <Skeleton className="h-8 w-12" />
          </div>
          {/* Badge status */}
          <Skeleton className="h-6 w-24 rounded-full" />
        </div>
        {/* Preço */}
        <Skeleton className="h-12 w-40" />
        {/* Classe */}
        <Skeleton className="h-5 w-20 rounded" />
      </div>

      {/* Card: detalhes da viagem */}
      <div className="rounded-lg border border-border bg-card p-5 space-y-3">
        <Skeleton className="h-4 w-32 mb-1" />
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex items-center justify-between border-b border-border py-3 last:border-0">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-32" />
          </div>
        ))}
      </div>

      {/* Card: scores */}
      <div className="rounded-lg border border-border bg-card p-5 space-y-4">
        <Skeleton className="h-4 w-36" />
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-6 w-12 rounded-full" />
            </div>
            <Skeleton className="h-2 w-full rounded-full" />
          </div>
        ))}
      </div>
    </div>
  )
}
