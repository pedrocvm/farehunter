'use client'

import { useState, useCallback } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

/**
 * Sincroniza um Record<string, string> com os search params da URL.
 *
 * Estratégia:
 * - Estado local (useState) garante reatividade imediata sem lag.
 * - window.history.replaceState atualiza a URL sem triggerar navegação do Next.js.
 * - Inicialização via lazy initializer do useState lê a URL no primeiro render,
 *   evitando flash de estado vazio e problemas de hydration.
 * - Parâmetros iguais ao default são omitidos da URL (mantém URL limpa).
 *
 * Requer <Suspense> no componente pai por causa de useSearchParams().
 */
export function useUrlState<T extends Record<string, string>>(
  defaults: T,
): [T, (updates: Partial<T>) => void] {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  // Lazy initializer: lê a URL uma vez no mount.
  // É seguro durante hydration pois searchParams é consistente com o servidor.
  const [state, setLocalState] = useState<T>(() =>
    Object.fromEntries(
      Object.keys(defaults).map((key) => [
        key,
        searchParams.get(key) ?? defaults[key as keyof T],
      ]),
    ) as T,
  )

  const setState = useCallback(
    (updates: Partial<T>) => {
      setLocalState((prev) => {
        const next = { ...prev, ...updates }

        // Constrói a nova query string omitindo valores iguais ao default
        const params = new URLSearchParams()
        for (const [key, value] of Object.entries(next)) {
          const isDefault = value === undefined || value === (defaults as Record<string, string>)[key]
          if (!isDefault) params.set(key, value as string)
        }

        const query = params.toString()
        // Atualiza a URL diretamente sem triggerar navegação do Next.js.
        // Isso garante que a URL reflita o estado imediatamente e persista no reload.
        window.history.replaceState(
          window.history.state,
          '',
          `${pathname}${query ? `?${query}` : ''}`,
        )

        return next
      })
    },
    [pathname, defaults],
  )

  return [state, setState]
}
