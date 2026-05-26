import { useState, useEffect, useCallback } from 'react'

// Versão da chave — mudar aqui ao adicionar hints novos (evita mostrar hints
// já vistos de versões anteriores para utilizadores que retornam)
const STORAGE_KEY = 'fh_onboarding_v1'

export type HintId = 'filters' | 'scores' | 'urgency' | 'highlight'

const ALL_HINTS: HintId[] = ['filters', 'scores', 'urgency', 'highlight']

interface OnboardingState {
  /** true se o hint específico ainda não foi dispensado */
  isVisible: (id: HintId) => boolean
  /** dispensar um hint individual */
  dismiss: (id: HintId) => void
  /** dispensar todos os hints de uma vez */
  dismissAll: () => void
  /** true se ainda há pelo menos um hint visível */
  hasAny: boolean
}

export function useOnboarding(): OnboardingState {
  // Começa como "nenhum dispensado" — preenchido após hidratação
  const [dismissed, setDismissed] = useState<Set<HintId>>(new Set())
  const [hydrated, setHydrated]   = useState(false)

  // Lê o localStorage apenas no cliente para evitar mismatch de hidratação
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        setDismissed(new Set(JSON.parse(raw) as HintId[]))
      }
    } catch {
      // localStorage indisponível (SSR, modo privado sem acesso) — ignora silenciosamente
    }
    setHydrated(true)
  }, [])

  const persist = (next: Set<HintId>) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]))
    } catch {}
  }

  const dismiss = useCallback((id: HintId) => {
    setDismissed((prev) => {
      const next = new Set(prev)
      next.add(id)
      persist(next)
      return next
    })
  }, [])

  const dismissAll = useCallback(() => {
    const next = new Set<HintId>(ALL_HINTS)
    setDismissed(next)
    persist(next)
  }, [])

  const isVisible = useCallback(
    (id: HintId) => hydrated && !dismissed.has(id),
    [hydrated, dismissed],
  )

  const hasAny = hydrated && ALL_HINTS.some((id) => !dismissed.has(id))

  return { isVisible, dismiss, dismissAll, hasAny }
}
