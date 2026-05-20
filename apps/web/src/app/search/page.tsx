import { SearchPageClient } from '@/components/search-page-client'

export default function SearchPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Buscar passagens</h1>
        <p className="text-sm text-muted-foreground">
          Escolha o modo de busca e informe suas preferências.
        </p>
      </div>

      {/* SearchPageClient é um client component que gerencia o fetch para
          POST /api/search e exibe o feedback (loading / success / error).
          Suspense para useSearchParams() é tratado dentro do componente. */}
      <SearchPageClient />
    </div>
  )
}
