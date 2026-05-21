import type { Deal } from '@/lib/types'

// InboxDeal estende Deal com flags de interação do usuário.
// favorited / ignored são gerenciados no cliente (localStorage).
export type InboxDeal = Deal & {
  favorited?: boolean
  ignored?: boolean
}

// Abas disponíveis na inbox — ordem reflete prioridade visual.
export type InboxTab =
  | 'unmissable'   // Imperdíveis: score >= 90, ACTIVE
  | 'good'         // Boas: score >= 75, ACTIVE
  | 'revalidated'  // Revalidação: status REVALIDATED
  | 'expired'      // Expiradas: status EXPIRED
  | 'ignored'      // Ignoradas: usuário marcou como ignorada
  | 'favorited'    // Favoritas: usuário marcou como favorita

export type InboxTabMeta = {
  id: InboxTab
  label: string
  emptyMessage: string
  emptyDetail: string
}

export const INBOX_TABS: InboxTabMeta[] = [
  {
    id: 'unmissable',
    label: 'Imperdíveis',
    emptyMessage: 'Nenhuma oferta imperdível no momento.',
    emptyDetail: 'O radar está buscando — as melhores oportunidades aparecerão aqui.',
  },
  {
    id: 'good',
    label: 'Boas',
    emptyMessage: 'Nenhuma boa oferta no momento.',
    emptyDetail: 'Continue monitorando — boas oportunidades aparecem com frequência.',
  },
  {
    id: 'revalidated',
    label: 'Revalidação',
    emptyMessage: 'Sem ofertas em revalidação.',
    emptyDetail: 'Ofertas verificadas após expiração aparecem aqui.',
  },
  {
    id: 'expired',
    label: 'Expiradas',
    emptyMessage: 'Nenhuma oferta expirada.',
    emptyDetail: 'Ofertas que saíram do ar ficam registradas aqui por tempo limitado.',
  },
  {
    id: 'ignored',
    label: 'Ignoradas',
    emptyMessage: 'Nenhuma oferta ignorada.',
    emptyDetail: 'Ofertas que você ignorou aparecem aqui para revisão futura.',
  },
  {
    id: 'favorited',
    label: 'Favoritas',
    emptyMessage: 'Nenhuma oferta favoritada ainda.',
    emptyDetail: 'Favorite as melhores ofertas para não perdê-las de vista.',
  },
]

// Determina em qual aba uma oferta aparece.
// Favoritas e Ignoradas têm prioridade sobre as demais categorias.
export function getInboxTab(deal: InboxDeal): InboxTab {
  if (deal.favorited) return 'favorited'
  if (deal.ignored)   return 'ignored'
  if (deal.status === 'EXPIRED')     return 'expired'
  if (deal.status === 'REVALIDATED') return 'revalidated'
  if ((deal.opportunityScore ?? 0) >= 90) return 'unmissable'
  return 'good'
}

// ─── localStorage interaction state ──────────────────────────────────────────

export const INBOX_FAVORITED_KEY = 'fh_inbox_favorited'
export const INBOX_IGNORED_KEY   = 'fh_inbox_ignored'

export function loadInboxInteractions(): { favorited: Set<string>; ignored: Set<string> } {
  try {
    const f = localStorage.getItem(INBOX_FAVORITED_KEY)
    const i = localStorage.getItem(INBOX_IGNORED_KEY)
    return {
      favorited: new Set<string>(f ? (JSON.parse(f) as string[]) : []),
      ignored:   new Set<string>(i ? (JSON.parse(i) as string[]) : []),
    }
  } catch {
    return { favorited: new Set(), ignored: new Set() }
  }
}

export function saveInboxInteractions(favorited: Set<string>, ignored: Set<string>): void {
  try {
    localStorage.setItem(INBOX_FAVORITED_KEY, JSON.stringify([...favorited]))
    localStorage.setItem(INBOX_IGNORED_KEY,   JSON.stringify([...ignored]))
  } catch { /* quota or SSR — ignore */ }
}
