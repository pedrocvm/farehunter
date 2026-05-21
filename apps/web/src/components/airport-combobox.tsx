'use client'

/**
 * AirportCombobox — reusable airport search field.
 *
 * Features:
 *  - Debounced search (500 ms) against /api/airports
 *  - Minimum 2 characters before first request fires
 *  - Loading / empty / error states
 *  - Full keyboard navigation (↑↓ Enter Escape Tab)
 *  - ARIA combobox / listbox semantics
 *  - Clear button when an airport is selected
 *  - Resolves an IATA code (e.g. from localStorage) to a full display label on mount
 *  - Results grouped by country when 3+ share the same country
 *  - Country flag emojis for quick visual recognition
 */

import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useId,
  useMemo,
  type KeyboardEvent,
  type ChangeEvent,
} from 'react'
import { cn } from '@/lib/utils'
import type { AirportOption } from '@/lib/airport-types'
import { COUNTRY_PT } from '@/lib/country-names'

// ─── Country-filter value helpers ─────────────────────────────────────────────
// A country-wide filter is encoded as "_country_BR" (underscore prefix + ISO CC).
// This string is passed through `value`/`onChange` just like a normal IATA code.

export const COUNTRY_PREFIX = '_country_'

export function isCountryValue(v: string): boolean {
  return v.startsWith(COUNTRY_PREFIX)
}

export function countryValueCC(v: string): string {
  return v.slice(COUNTRY_PREFIX.length).toUpperCase()
}

function makeCountryValue(cc: string): string {
  return `${COUNTRY_PREFIX}${cc.toUpperCase()}`
}

// ─── Types ────────────────────────────────────────────────────────────────────

type FetchStatus = 'idle' | 'loading' | 'results' | 'empty' | 'error'

export interface AirportComboboxProps {
  value:     string
  onChange:  (iataCode: string) => void
  onSelect?: (airport: AirportOption | null) => void
  label:     string
  hideLabel?: boolean
  placeholder?: string
  required?: boolean
  error?:    string
  disabled?: boolean
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Display label for the input after selection. */
function toDisplayLabel(a: AirportOption): string {
  if (isCountryValue(a.iataCode)) {
    const cc   = countryValueCC(a.iataCode)
    const name = COUNTRY_PT[cc] ?? a.city
    return `${countryFlag(cc)} Todos em ${name}`
  }
  return `${a.city} — ${a.name}`
}

/** Converts a 2-letter ISO country code to a flag emoji. */
function countryFlag(cc: string): string {
  if (!cc || cc.length !== 2) return '🌐'
  const pts = [...cc.toUpperCase()].map(
    (c) => 0x1f1e6 + c.charCodeAt(0) - 65,
  )
  return String.fromCodePoint(...pts)
}

// ─── Result grouping ──────────────────────────────────────────────────────────

type ResultGroup = {
  countryCode: string
  country:     string
  flag:        string
  airports:    AirportOption[]
  /** Flat index offset so keyboard activeIdx maps correctly across groups */
  offset:      number
}

/**
 * Groups airports by country when ≥ 3 results share a country.
 * Otherwise returns one group per airport (no visible grouping).
 * Single-country result sets always group (even with < 3 airports).
 */
function groupResults(airports: AirportOption[]): ResultGroup[] {
  if (airports.length === 0) return []

  // Tally by country
  const countByCC = new Map<string, number>()
  for (const a of airports) {
    countByCC.set(a.countryCode, (countByCC.get(a.countryCode) ?? 0) + 1)
  }

  const allSameCountry = countByCC.size === 1
  const shouldGroup = (cc: string) =>
    allSameCountry || (countByCC.get(cc) ?? 0) >= 3

  // Build ordered groups
  const groupMap = new Map<string, ResultGroup>()
  for (const a of airports) {
    const key = shouldGroup(a.countryCode) ? a.countryCode : `__${a.iataCode}`
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        countryCode: a.countryCode,
        country:     a.country,
        flag:        countryFlag(a.countryCode),
        airports:    [],
        offset:      0,
      })
    }
    groupMap.get(key)!.airports.push(a)
  }

  // Assign flat offsets so keyboard nav can map index → airport.
  // NOTE: offset 0 is reserved for the country-all option when present —
  // the actual offset calculation happens in the component after that option is prepended.
  let offset = 0
  const groups = [...groupMap.values()]
  for (const g of groups) {
    g.offset = offset
    offset += g.airports.length
  }

  return groups
}

// ─── Component ────────────────────────────────────────────────────────────────

export function AirportCombobox({
  value,
  onChange,
  onSelect,
  label,
  hideLabel    = false,
  placeholder  = 'Cidade, aeroporto ou código',
  required     = false,
  error,
  disabled     = false,
}: AirportComboboxProps) {
  const uid       = useId()
  const inputId   = `${uid}-input`
  const listboxId = `${uid}-listbox`

  // ── State ──────────────────────────────────────────────────────────────────

  const [query,       setQuery]       = useState('')
  const [fetchStatus, setFetchStatus] = useState<FetchStatus>('idle')
  const [results,     setResults]     = useState<AirportOption[]>([])
  const [activeIdx,   setActiveIdx]   = useState(-1)
  const [isOpen,      setIsOpen]      = useState(false)
  const [selected,    setSelected]    = useState<AirportOption | null>(null)

  // ── Refs ───────────────────────────────────────────────────────────────────

  const containerRef    = useRef<HTMLDivElement>(null)
  const inputRef        = useRef<HTMLInputElement>(null)
  const listRef         = useRef<HTMLUListElement>(null)
  const debounceTimer   = useRef<ReturnType<typeof setTimeout> | null>(null)
  const abortCtrl       = useRef<AbortController | null>(null)
  const lastResolvedRef = useRef<string>('')

  // ── Grouping (derived) ─────────────────────────────────────────────────────

  const groups = useMemo(() => groupResults(results), [results])

  // "Todos em [país]" synthetic option — shown when results are dominated by
  // one country (3+ airports or 100% from same country)
  const countryAllOption = useMemo<AirportOption | null>(() => {
    if (results.length < 2) return null
    const dominant = groups[0]
    if (!dominant) return null
    const dominated =
      dominant.airports.length >= 3 ||
      (groups.length === 1 && dominant.airports.length >= 2)
    if (!dominated) return null
    const cc   = dominant.countryCode
    const name = COUNTRY_PT[cc] ?? dominant.country
    return {
      id:          makeCountryValue(cc),
      iataCode:    makeCountryValue(cc),
      name:        'Todos os aeroportos',
      city:        name,
      country:     dominant.country,
      countryCode: cc,
    }
  }, [groups, results.length])

  // Flat list for keyboard nav — country-all option is index 0 when present
  const flatResults = useMemo(() => {
    const airports = groups.flatMap((g) => g.airports)
    return countryAllOption ? [countryAllOption, ...airports] : airports
  }, [groups, countryAllOption])

  // ── Initial-value resolution ───────────────────────────────────────────────
  // Resolves a saved value back to a display label on mount or when value changes.
  // Handles both normal IATA codes ("GRU") and country values ("_country_BR").

  useEffect(() => {
    const raw = value ?? ''
    if (!raw) return

    // ── Country-filter value ("_country_BR") ──────────────────────────────
    if (isCountryValue(raw)) {
      const cc   = countryValueCC(raw)
      const name = COUNTRY_PT[cc] ?? cc
      const synthetic: AirportOption = {
        id:          raw,
        iataCode:    raw,
        name:        'Todos os aeroportos',
        city:        name,
        country:     name,
        countryCode: cc,
      }
      lastResolvedRef.current = raw
      setSelected(synthetic)
      setQuery(toDisplayLabel(synthetic))
      return
    }

    // ── Normal IATA code ("GRU") ───────────────────────────────────────────
    const upper = raw.toUpperCase()
    if (!/^[A-Z]{3}$/.test(upper)) return
    if (selected?.iataCode === upper) return
    if (lastResolvedRef.current === upper) return

    const ctrl = new AbortController()

    fetch(`/api/airports?q=${encodeURIComponent(upper)}&limit=5`, {
      signal: ctrl.signal,
    })
      .then((r) => r.json() as Promise<{ data: AirportOption[] }>)
      .then(({ data }) => {
        const exact = data.find((a) => a.iataCode === upper)
        if (exact) {
          lastResolvedRef.current = upper
          setSelected(exact)
          setQuery(toDisplayLabel(exact))
        } else {
          setQuery(upper)
        }
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return
        setQuery(upper)
      })

    return () => ctrl.abort()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  // ── Sync cleared value from parent ────────────────────────────────────────

  useEffect(() => {
    if (!value && selected) {
      setSelected(null)
      setQuery('')
    }
  }, [value, selected])

  // ── Fetch logic ────────────────────────────────────────────────────────────

  const fetchResults = useCallback(async (q: string) => {
    if (q.length < 2) {
      setResults([])
      setFetchStatus('idle')
      setIsOpen(false)
      return
    }

    abortCtrl.current?.abort()
    abortCtrl.current = new AbortController()
    setFetchStatus('loading')
    setIsOpen(true)

    try {
      const res = await fetch(
        `/api/airports?q=${encodeURIComponent(q)}&limit=15`,
        { signal: abortCtrl.current.signal },
      )
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json    = await res.json() as { data?: AirportOption[] }
      const airports = json.data ?? []
      setResults(airports)
      setFetchStatus(airports.length > 0 ? 'results' : 'empty')
      setActiveIdx(-1)
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return
      setFetchStatus('error')
    }
  }, [])

  // Debounce 500 ms — only fires when no airport is selected
  useEffect(() => {
    if (selected) return
    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => void fetchResults(query), 500)
    return () => { if (debounceTimer.current) clearTimeout(debounceTimer.current) }
  }, [query, selected, fetchResults])

  // ── Close on outside click ─────────────────────────────────────────────────

  useEffect(() => {
    function onOutside(e: MouseEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setIsOpen(false)
    }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [])

  // ── Scroll active item into view ───────────────────────────────────────────

  useEffect(() => {
    if (activeIdx >= 0 && listRef.current) {
      const item = listRef.current.querySelector<HTMLElement>(
        `[data-flat-idx="${activeIdx}"]`,
      )
      item?.scrollIntoView({ block: 'nearest' })
    }
  }, [activeIdx])

  // ── Selection ──────────────────────────────────────────────────────────────

  function selectAirport(airport: AirportOption) {
    setSelected(airport)
    setQuery(toDisplayLabel(airport))
    setIsOpen(false)
    setResults([])
    setFetchStatus('idle')
    setActiveIdx(-1)
    onChange(airport.iataCode)
    onSelect?.(airport)
  }

  function clearSelection() {
    setSelected(null)
    setQuery('')
    setResults([])
    setFetchStatus('idle')
    setIsOpen(false)
    setActiveIdx(-1)
    lastResolvedRef.current = ''
    onChange('')
    onSelect?.(null)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  // ── Input handlers ─────────────────────────────────────────────────────────

  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    const v = e.target.value
    setQuery(v)
    if (selected) { setSelected(null); onSelect?.(null) }
    // Never commit a tentative value while typing — only selectAirport() commits.
    onChange('')
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!isOpen) {
      if (e.key === 'ArrowDown' && flatResults.length > 0) {
        setIsOpen(true)
        setActiveIdx(0)
        e.preventDefault()
      }
      return
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setActiveIdx((i) => Math.min(i + 1, flatResults.length - 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        setActiveIdx((i) => Math.max(i - 1, -1))
        break
      case 'Enter':
        e.preventDefault()
        if (activeIdx >= 0) {
          const target = flatResults[activeIdx]
          if (target) selectAirport(target)
        }
        break
      case 'Escape':
        e.preventDefault()
        setIsOpen(false)
        setActiveIdx(-1)
        if (selected) setQuery(toDisplayLabel(selected))
        break
      case 'Tab':
        setIsOpen(false)
        break
    }
  }

  // ── Derived ────────────────────────────────────────────────────────────────

  const showDropdown =
    isOpen &&
    (fetchStatus === 'loading' ||
      fetchStatus === 'results' ||
      fetchStatus === 'empty' ||
      fetchStatus === 'error')

  const hasError = Boolean(error)

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div ref={containerRef} className="relative flex flex-col">

      {/* ── Label ─────────────────────────────────────────────────────────── */}
      <label
        htmlFor={inputId}
        className={hideLabel ? 'sr-only' : 'mb-1 block text-xs font-medium text-muted-foreground'}
      >
        {label}
        {required && <span className="ml-0.5 text-red-500" aria-hidden>*</span>}
        {required && <span className="sr-only">(obrigatório)</span>}
      </label>

      {/* ── Input wrapper ──────────────────────────────────────────────────── */}
      <div
        className={cn(
          'relative flex items-center rounded-md border bg-background transition-colors',
          hasError  ? 'border-red-400'  : 'border-border',
          !disabled && 'focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-0',
          disabled  && 'pointer-events-none opacity-50',
        )}
      >
        {/* Flag + IATA badge — only when an airport is fully selected */}
        {selected && (
          <span className="ml-2.5 flex shrink-0 items-center gap-1.5">
            <span className="text-base leading-none" aria-hidden>
              {countryFlag(selected.countryCode)}
            </span>
            <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-primary">
              {selected.iataCode}
            </span>
          </span>
        )}

        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          aria-controls={listboxId}
          aria-activedescendant={
            activeIdx >= 0 ? `${listboxId}-opt-${activeIdx}` : undefined
          }
          aria-autocomplete="list"
          aria-required={required}
          aria-invalid={hasError}
          aria-describedby={hasError ? `${inputId}-error` : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
          value={query}
          onChange={handleChange}
          onFocus={() => { if (!selected && results.length > 0) setIsOpen(true) }}
          onKeyDown={handleKeyDown}
          placeholder={selected ? '' : placeholder}
          className={cn(
            'min-w-0 flex-1 bg-transparent py-2 text-sm outline-none',
            'placeholder:text-muted-foreground',
            selected ? 'pl-2 pr-1' : 'px-3',
          )}
        />

        {/* Trailing: spinner | clear | search icon */}
        <div className="flex shrink-0 items-center pr-2.5">
          {fetchStatus === 'loading' && (
            <span
              className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-muted-foreground/40 border-t-primary"
              role="status"
              aria-label="Buscando aeroportos…"
            />
          )}
          {selected && !disabled && (
            <button
              type="button"
              aria-label="Limpar seleção"
              onClick={clearSelection}
              className="rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden>
                <path d="M1.5 1.5l11 11M12.5 1.5l-11 11" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
              </svg>
            </button>
          )}
          {!selected && fetchStatus !== 'loading' && (
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="text-muted-foreground/50" aria-hidden>
              <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.5"/>
              <path d="M10 10l2.5 2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
          )}
        </div>
      </div>

      {/* ── Validation error ───────────────────────────────────────────────── */}
      {hasError && (
        <p id={`${inputId}-error`} className="mt-1 text-xs text-red-500" role="alert">
          {error}
        </p>
      )}

      {/* ── Dropdown ──────────────────────────────────────────────────────── */}
      {showDropdown && (
        <ul
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-label={`Sugestões para ${label}`}
          className={cn(
            'absolute top-full z-50 mt-1 w-full min-w-[22rem]',
            'overflow-hidden rounded-xl border border-border bg-background',
            'shadow-xl shadow-black/10',
            'max-h-80 overflow-y-auto',
          )}
        >
          {/* Loading */}
          {fetchStatus === 'loading' && (
            <li role="option" aria-selected={false}
              className="flex items-center gap-2.5 px-4 py-3.5 text-sm text-muted-foreground">
              <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" aria-hidden/>
              Buscando aeroportos…
            </li>
          )}

          {/* Empty */}
          {fetchStatus === 'empty' && (
            <li role="option" aria-selected={false}
              className="px-4 py-4 text-sm text-muted-foreground">
              <span className="block font-medium text-foreground">Nenhum resultado</span>
              <span className="mt-0.5 block text-xs">
                Tente o código IATA, nome da cidade ou do aeroporto
              </span>
            </li>
          )}

          {/* Error */}
          {fetchStatus === 'error' && (
            <li role="option" aria-selected={false}
              className="px-4 py-3.5 text-sm text-red-500">
              Não foi possível carregar sugestões. Verifique a ligação.
            </li>
          )}

          {/* Results — country-all option first, then grouped airports */}
          {fetchStatus === 'results' && (
            <>
              {/* "Todos em [País]" option */}
              {countryAllOption && (() => {
                const flatIdx  = 0
                const isActive = flatIdx === activeIdx
                const cc       = countryAllOption.countryCode
                const name     = COUNTRY_PT[cc] ?? countryAllOption.country
                return (
                  <li
                    key={countryAllOption.iataCode}
                    id={`${listboxId}-opt-0`}
                    data-flat-idx={0}
                    role="option"
                    aria-selected={isActive}
                    onMouseDown={(e) => { e.preventDefault(); selectAirport(countryAllOption) }}
                    onMouseEnter={() => setActiveIdx(0)}
                    className={cn(
                      'flex cursor-pointer select-none items-center gap-3 px-4 py-3',
                      'border-b border-border/60 transition-colors duration-75',
                      isActive
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted/30 hover:bg-accent/60',
                    )}
                  >
                    <span className="text-xl leading-none" aria-hidden>
                      {countryFlag(cc)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={cn(
                        'text-sm font-semibold leading-tight',
                        isActive ? 'text-primary-foreground' : 'text-foreground',
                      )}>
                        Qualquer aeroporto em {name}
                      </p>
                      <p className={cn(
                        'text-xs leading-tight',
                        isActive ? 'text-primary-foreground/75' : 'text-muted-foreground',
                      )}>
                        Filtra por todos os aeroportos do país
                      </p>
                    </div>
                    <span className={cn(
                      'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium',
                      isActive
                        ? 'bg-primary-foreground/20 text-primary-foreground'
                        : 'bg-muted text-muted-foreground',
                    )}>
                      {groups[0]?.airports.length}+ aeroportos
                    </span>
                  </li>
                )
              })()}

              {/* Per-country groups */}
              {groups.map((group, gi) => {
                // When countryAllOption is shown, all flat indices shift by 1
                const idxOffset = countryAllOption ? group.offset + 1 : group.offset
                return (
                  <li key={group.countryCode + gi} role="none">
                    {/* Country header — only when group has multiple airports */}
                    {group.airports.length >= 2 && (
                      <div className={cn(
                        'flex items-center gap-2 px-4 py-1.5',
                        'bg-muted/50 text-xs font-semibold text-muted-foreground',
                        (gi > 0 || countryAllOption) && 'border-t border-border/60',
                      )}>
                        <span aria-hidden>{group.flag}</span>
                        <span className="uppercase tracking-wide">{group.country}</span>
                        <span className="ml-auto font-normal">
                          {group.airports.length} aeroporto{group.airports.length !== 1 ? 's' : ''}
                        </span>
                      </div>
                    )}

                    <ul role="none">
                      {group.airports.map((airport, ai) => {
                        const flatIdx  = idxOffset + ai
                        const isActive = flatIdx === activeIdx

                        return (
                          <li
                            key={airport.iataCode}
                            id={`${listboxId}-opt-${flatIdx}`}
                            data-flat-idx={flatIdx}
                            role="option"
                            aria-selected={isActive}
                            onMouseDown={(e) => { e.preventDefault(); selectAirport(airport) }}
                            onMouseEnter={() => setActiveIdx(flatIdx)}
                            className={cn(
                              'flex cursor-pointer select-none items-center gap-3 px-4 py-2.5',
                              'transition-colors duration-75',
                              isActive
                                ? 'bg-primary text-primary-foreground'
                                : 'hover:bg-accent/50',
                              ai > 0 && group.airports.length < 2 && 'border-t border-border/40',
                              ai > 0 && group.airports.length >= 2 && 'border-t border-border/20',
                            )}
                          >
                            {/* Flag + IATA badge */}
                            <div className="flex shrink-0 flex-col items-center gap-0.5">
                              {group.airports.length < 2 && (
                                <span className="text-sm leading-none" aria-hidden>
                                  {countryFlag(airport.countryCode)}
                                </span>
                              )}
                              <span className={cn(
                                'rounded px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums tracking-wide',
                                isActive
                                  ? 'bg-primary-foreground/20 text-primary-foreground'
                                  : 'bg-muted text-muted-foreground',
                              )}>
                                {airport.iataCode}
                              </span>
                            </div>

                            {/* City + airport name */}
                            <div className="min-w-0 flex-1">
                              <p className={cn(
                                'truncate text-sm font-semibold leading-tight',
                                isActive ? 'text-primary-foreground' : 'text-foreground',
                              )}>
                                {airport.city}
                              </p>
                              <p className={cn(
                                'truncate text-xs leading-tight',
                                isActive ? 'text-primary-foreground/75' : 'text-muted-foreground',
                              )}>
                                {airport.name}
                                {group.airports.length < 2 && <> · {airport.country}</>}
                              </p>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </li>
                )
              })}
            </>
          )}
        </ul>
      )}
    </div>
  )
}
