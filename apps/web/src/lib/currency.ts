/**
 * Currency utilities for FareHunter.
 *
 * - Supported currencies: BRL, USD, EUR, GBP
 * - Exchange rates fetched from api.frankfurter.app (free, no key needed)
 * - Rates are cached in localStorage for 6 hours to avoid hammering the API
 * - User's currency preference is persisted in a cookie so it survives page reloads
 */

export const SUPPORTED_CURRENCIES = ['BRL', 'USD', 'EUR', 'GBP'] as const
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number]
export const DEFAULT_CURRENCY: SupportedCurrency = 'BRL'

export type ExchangeRates = Record<string, number>

// ─── localStorage cache ───────────────────────────────────────────────────────

const RATES_CACHE_KEY = 'fh_exchange_rates'
const RATES_CACHE_TTL = 6 * 60 * 60 * 1_000 // 6 h

interface CachedRates {
  rates: ExchangeRates
  fetchedAt: number
}

function readCachedRates(): ExchangeRates | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(RATES_CACHE_KEY)
    if (!raw) return null
    const cached: CachedRates = JSON.parse(raw)
    if (Date.now() - cached.fetchedAt > RATES_CACHE_TTL) return null
    return cached.rates
  } catch {
    return null
  }
}

function writeCachedRates(rates: ExchangeRates): void {
  if (typeof window === 'undefined') return
  try {
    const cached: CachedRates = { rates, fetchedAt: Date.now() }
    localStorage.setItem(RATES_CACHE_KEY, JSON.stringify(cached))
  } catch {
    // localStorage full or unavailable — ignore
  }
}

// ─── Fetch rates ──────────────────────────────────────────────────────────────

/**
 * Returns exchange rates with USD as base (rates['USD'] = 1).
 * Cached in localStorage for 6 hours; falls back to a minimal hardcoded table
 * if the network request fails.
 */
export async function getExchangeRates(): Promise<ExchangeRates> {
  const cached = readCachedRates()
  if (cached) return cached

  try {
    const res = await fetch('https://api.frankfurter.app/latest?base=USD', {
      next: { revalidate: 21_600 }, // Next.js fetch cache — 6 h
    })
    if (!res.ok) throw new Error(`frankfurter HTTP ${res.status}`)

    const json = (await res.json()) as { rates: Record<string, number> }
    const rates: ExchangeRates = { ...json.rates, USD: 1 }
    writeCachedRates(rates)
    return rates
  } catch {
    // Network failed — return approximate fallback so the UI doesn't break
    return FALLBACK_RATES
  }
}

/** Rough fallback rates (USD base) — used only when the network is unavailable */
const FALLBACK_RATES: ExchangeRates = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  BRL: 5.05,
}

// ─── Conversion ───────────────────────────────────────────────────────────────

/**
 * Converts `amount` from one currency to another using the provided rates table
 * (which must have USD as base, i.e. rates['USD'] = 1).
 */
export function convertAmount(
  amount: number,
  from: string,
  to: string,
  rates: ExchangeRates,
): number {
  if (from === to) return amount
  const fromRate = rates[from] ?? 1
  const toRate = rates[to] ?? 1
  return (amount / fromRate) * toRate
}

// ─── Formatting ───────────────────────────────────────────────────────────────

export function formatCurrency(amount: number, currency: string): string {
  try {
    // Show cents only when they're significant — €14.99 stays "€14,99",
    // €100.00 collapses to "€100". Hides false equality (€14.99/€15.99 → both "€15").
    const hasCents = Math.round(amount * 100) % 100 !== 0
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency,
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: hasCents ? 2 : 0,
    }).format(amount)
  } catch {
    return `${currency} ${amount.toFixed(2)}`
  }
}

// ─── Cookie helpers ───────────────────────────────────────────────────────────

const COOKIE_NAME = 'fh_currency'

/** Reads the user's preferred currency from the fh_currency cookie. */
export function getCurrencyFromCookie(): SupportedCurrency {
  if (typeof document === 'undefined') return DEFAULT_CURRENCY
  const match = document.cookie.match(
    new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`),
  )
  const value = match?.[1]
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(value ?? '')
    ? (value as SupportedCurrency)
    : DEFAULT_CURRENCY
}

/** Persists the user's currency preference in a 1-year cookie. */
export function saveCurrencyToCookie(currency: SupportedCurrency): void {
  if (typeof document === 'undefined') return
  document.cookie = `${COOKIE_NAME}=${currency}; max-age=31536000; path=/; SameSite=Lax`
}
