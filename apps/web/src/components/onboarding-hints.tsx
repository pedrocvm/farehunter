'use client'

import { useOnboarding, type HintId } from '@/hooks/use-onboarding'

// ─── Definição de cada hint ────────────────────────────────────────────────────

interface HintDef {
  id: HintId
  icon: string
  title: string
  body: string
}

const HINTS: HintDef[] = [
  {
    id:    'filters',
    icon:  '🔍',
    title: 'Filtra as ofertas',
    body:  'Usa os filtros para refinar por origem, destino, preço máximo e score mínimo. A URL guarda os filtros — podes partilhá-la.',
  },
  {
    id:    'scores',
    icon:  '📊',
    title: 'O que são os scores?',
    body:  'Cada oferta tem 3 scores (0–100): Oportunidade (quão boa é a tarifa), Confiança (fiabilidade da fonte) e Fit pessoal (alinhamento com as tuas preferências).',
  },
  {
    id:    'urgency',
    icon:  '⏰',
    title: 'Indicadores de urgência',
    body:  '"Expira em breve" (vermelho) e "Alta demanda" (âmbar) assinalam tarifas que tendem a desaparecer rapidamente. Age depressa nessas.',
  },
  {
    id:    'highlight',
    icon:  '🎯',
    title: 'Define a tua meta de preço',
    body:  'Insere um valor no campo "Meta" para destacar automaticamente as ofertas abaixo do teu orçamento.',
  },
]

// ─── Componente de hint individual ────────────────────────────────────────────

function HintCard({
  hint,
  onDismiss,
}: {
  hint: HintDef
  onDismiss: () => void
}) {
  return (
    <div
      role="note"
      className="relative flex min-w-[220px] max-w-[260px] flex-col gap-1.5 rounded-lg border border-blue-100 bg-blue-50 px-4 py-3 text-sm shadow-sm dark:border-blue-900 dark:bg-blue-950/40"
    >
      {/* Botão de fechar */}
      <button
        type="button"
        aria-label={`Dispensar dica: ${hint.title}`}
        onClick={onDismiss}
        className="absolute right-2 top-2 rounded p-0.5 text-blue-400 hover:bg-blue-100 hover:text-blue-600 dark:hover:bg-blue-900"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
          <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
      </button>

      {/* Conteúdo */}
      <p className="pr-4 font-semibold text-blue-900 dark:text-blue-200">
        {hint.icon} {hint.title}
      </p>
      <p className="text-xs leading-relaxed text-blue-800 dark:text-blue-300">
        {hint.body}
      </p>
    </div>
  )
}

// ─── Componente principal ─────────────────────────────────────────────────────

export function OnboardingHints() {
  const { isVisible, dismiss, dismissAll, hasAny } = useOnboarding()

  // Não renderiza nada se todos os hints já foram dispensados
  if (!hasAny) return null

  const visibleHints = HINTS.filter((h) => isVisible(h.id))
  if (visibleHints.length === 0) return null

  return (
    <div
      role="region"
      aria-label="Dicas de utilização"
      className="space-y-2"
    >
      {/* Cabeçalho da faixa */}
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">
          💡 Dicas para começar
        </p>
        <button
          type="button"
          onClick={dismissAll}
          className="text-xs text-muted-foreground underline-offset-2 hover:underline"
        >
          Dispensar tudo
        </button>
      </div>

      {/* Faixa horizontal com scroll */}
      <div className="flex gap-3 overflow-x-auto pb-1 scrollbar-none">
        {visibleHints.map((hint) => (
          <HintCard
            key={hint.id}
            hint={hint}
            onDismiss={() => dismiss(hint.id)}
          />
        ))}
      </div>
    </div>
  )
}
