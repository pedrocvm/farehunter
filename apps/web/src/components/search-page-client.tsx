'use client'

import { useState, Suspense } from 'react'
import Link from 'next/link'
import { AdvancedSearchForm } from '@/components/advanced-search-form'
import type { SearchParams } from '@/lib/search-schema'

// ─── State machine ────────────────────────────────────────────────────────────

type Idle    = { kind: 'idle' }
type Loading = { kind: 'loading' }
type Success = { kind: 'success'; id: string; mode: string; persisted: boolean }
type Failure = { kind: 'error';   message: string }
type Status  = Idle | Loading | Success | Failure

// ─── Component ────────────────────────────────────────────────────────────────

export function SearchPageClient() {
  const [status, setStatus] = useState<Status>({ kind: 'idle' })

  function handleSearch(params: SearchParams) {
    setStatus({ kind: 'loading' })

    fetch('/api/search', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(params),
    })
      .then(async (res) => {
        const json = await res.json() as unknown

        if (!res.ok || isApiError(json)) {
          const message = isApiError(json) ? json.error.message : 'Erro inesperado.'
          setStatus({ kind: 'error', message })
          return
        }

        const data = (json as { data: { id: string; mode: string; persisted: boolean } }).data
        setStatus({ kind: 'success', id: data.id, mode: data.mode, persisted: data.persisted })
      })
      .catch(() => {
        setStatus({ kind: 'error', message: 'Não foi possível conectar ao servidor. Tente novamente.' })
      })
  }

  // After success or error, let the user restart the search.
  function handleReset() {
    setStatus({ kind: 'idle' })
  }

  // ─── Feedback overlays ─────────────────────────────────────────────────────

  if (status.kind === 'loading') {
    return <SearchFeedback variant="loading" />
  }

  if (status.kind === 'success') {
    return <SearchFeedback variant="success" id={status.id} mode={status.mode} persisted={status.persisted} onReset={handleReset} />
  }

  if (status.kind === 'error') {
    return <SearchFeedback variant="error" message={status.message} onReset={handleReset} />
  }

  // ─── Idle: show the form ───────────────────────────────────────────────────
  return (
    // Suspense is required by App Router when a child uses useSearchParams().
    <Suspense>
      <AdvancedSearchForm onSearch={handleSearch} />
    </Suspense>
  )
}

// ─── Feedback card ────────────────────────────────────────────────────────────

type FeedbackProps =
  | { variant: 'loading' }
  | { variant: 'success'; id: string; mode: string; persisted: boolean; onReset: () => void }
  | { variant: 'error';   message: string;          onReset: () => void }

function SearchFeedback(props: FeedbackProps) {
  if (props.variant === 'loading') {
    return (
      <div className="flex flex-col items-center gap-4 rounded-lg border border-border bg-card p-8 shadow-sm text-center">
        {/* Spinner */}
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-muted border-t-primary" />
        <p className="text-sm font-medium text-muted-foreground">Enviando busca…</p>
      </div>
    )
  }

  if (props.variant === 'success') {
    const modeLabel: Record<string, string> = {
      exact:    'Exata',
      flexible: 'Flexível',
      anywhere: 'Qualquer destino',
    }

    return (
      <div className="flex flex-col gap-5 rounded-lg border border-emerald-200 bg-emerald-50 p-6 shadow-sm dark:border-emerald-800 dark:bg-emerald-950/30">
        <div className="flex items-start gap-3">
          {/* Check icon */}
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white text-xs font-bold">
            ✓
          </span>
          <div>
            <p className="font-semibold text-emerald-800 dark:text-emerald-300">
              Busca registrada com sucesso
            </p>
            <p className="mt-0.5 text-sm text-emerald-700 dark:text-emerald-400">
              Modo: {modeLabel[props.mode] ?? props.mode}
            </p>
          </div>
        </div>

        {/* Request ID */}
        <div className="rounded-md border border-emerald-200 bg-white/60 px-3 py-2 dark:border-emerald-800 dark:bg-black/20">
          <p className="text-xs text-muted-foreground">ID da busca</p>
          <p className="font-mono text-sm font-medium break-all">{props.id}</p>
          {!props.persisted && (
            <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
              ⚠ Busca válida, mas não persistida (banco não configurado).
            </p>
          )}
        </div>

        <p className="text-sm text-emerald-700 dark:text-emerald-400">
          A busca foi enviada para processamento. Os resultados aparecerão na lista de ofertas em breve.
        </p>

        <div className="flex flex-wrap gap-3">
          <Link
            href="/deals"
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
          >
            Ver ofertas disponíveis
          </Link>
          <button
            type="button"
            onClick={props.onReset}
            className="rounded-md border border-emerald-300 px-4 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-100 transition-colors dark:border-emerald-700 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
          >
            Nova busca
          </button>
        </div>
      </div>
    )
  }

  // Error state
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-red-200 bg-red-50 p-6 shadow-sm dark:border-red-800 dark:bg-red-950/30">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-500 text-white text-xs font-bold">
          ✕
        </span>
        <div>
          <p className="font-semibold text-red-800 dark:text-red-300">Erro ao enviar busca</p>
          <p className="mt-0.5 text-sm text-red-700 dark:text-red-400">{props.message}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={props.onReset}
        className="self-start rounded-md border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100 transition-colors dark:border-red-700 dark:text-red-300 dark:hover:bg-red-900/30"
      >
        Tentar novamente
      </button>
    </div>
  )
}

// ─── Type guard ───────────────────────────────────────────────────────────────

function isApiError(v: unknown): v is { error: { message: string } } {
  return (
    typeof v === 'object' && v !== null &&
    'error' in v &&
    typeof (v as Record<string, unknown>)['error'] === 'object'
  )
}
