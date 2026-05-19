import { cn } from '@/lib/utils'

/**
 * Bloco de placeholder com animação de pulse (Tailwind animate-pulse).
 * Combinar com dimensões que correspondam ao conteúdo real para evitar
 * layout shift quando o conteúdo carregar.
 */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('animate-pulse rounded-md bg-muted', className)}
    />
  )
}
