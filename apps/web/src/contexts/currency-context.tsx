'use client'

/**
 * CurrencyContext
 *
 * Provides the user's preferred display currency and conversion utilities
 * to every component in the tree.
 *
 * Persistence: the preference is stored in the `fh_currency` cookie so it
 * survives full-page navigations and can eventually be read server-side.
 *
 * Exchange rates: fetched from api.frankfurter.app on mount, with a 6-hour
 * localStorage cache. Falls back to hardcoded approximations on network error.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import {
  convertAmount,
  DEFAULT_CURRENCY,
  formatCurrency,
  getCurrencyFromCookie,
  getExchangeRates,
  saveCurrencyToCookie,
  type ExchangeRates,
  type SupportedCurrency,
} from '@/lib/currency'

// ─── Context shape ────────────────────────────────────────────────────────────

interface CurrencyContextValue {
  /** The user's currently selected display currency. */
  currency: SupportedCurrency
  /** Change the display currency and persist the choice. */
  setCurrency: (c: SupportedCurrency) => void
  /** Live exchange rates (null while loading). */
  rates: ExchangeRates | null
  /**
   * Converts `amount` from `fromCurrency` to the user's preferred currency
   * and returns a formatted string (e.g. "R$ 5.234").
   * While rates are loading, formats in the original currency as a fallback.
   */
  formatPrice: (amount: number, fromCurrency: string) => string
}

// ─── Context ──────────────────────────────────────────────────────────────────

const CurrencyContext = createContext<CurrencyContextValue | null>(null)

// ─── Provider ─────────────────────────────────────────────────────────────────

export function CurrencyProvider({ children }: { children: ReactNode }) {
  // Start with the default; will be overwritten on mount from cookie.
  const [currency, setCurrencyState] = useState<SupportedCurrency>(DEFAULT_CURRENCY)
  const [rates, setRates] = useState<ExchangeRates | null>(null)

  // Hydrate currency preference from cookie (client-only).
  useEffect(() => {
    setCurrencyState(getCurrencyFromCookie())
  }, [])

  // Fetch exchange rates once on mount.
  useEffect(() => {
    getExchangeRates()
      .then(setRates)
      .catch((err: unknown) => console.error('[CurrencyProvider] failed to fetch rates', err))
  }, [])

  const setCurrency = useCallback((c: SupportedCurrency) => {
    setCurrencyState(c)
    saveCurrencyToCookie(c)
  }, [])

  const formatPrice = useCallback(
    (amount: number, fromCurrency: string): string => {
      if (!rates) {
        // Rates not yet loaded — show price in original currency as placeholder.
        return formatCurrency(amount, fromCurrency)
      }
      const converted = convertAmount(amount, fromCurrency, currency, rates)
      return formatCurrency(converted, currency)
    },
    [currency, rates],
  )

  const value = useMemo<CurrencyContextValue>(
    () => ({ currency, setCurrency, rates, formatPrice }),
    [currency, setCurrency, rates, formatPrice],
  )

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useCurrency(): CurrencyContextValue {
  const ctx = useContext(CurrencyContext)
  if (!ctx) throw new Error('useCurrency() must be called inside <CurrencyProvider>')
  return ctx
}
