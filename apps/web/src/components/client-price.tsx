'use client'

/**
 * Thin client wrapper that converts and formats a price using the user's
 * preferred currency. Usable inside server components — the conversion logic
 * runs only on the client after hydration.
 */

import { useCurrency } from '@/contexts/currency-context'

interface ClientPriceProps {
  price: number
  currency: string
  className?: string
}

export function ClientPrice({ price, currency, className }: ClientPriceProps) {
  const { formatPrice } = useCurrency()
  return <span className={className}>{formatPrice(price, currency)}</span>
}
