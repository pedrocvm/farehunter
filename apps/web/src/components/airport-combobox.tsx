'use client'

/**
 * AirportCombobox — reusable airport search field.
 *
 * Features:
 *  - Debounced search (300 ms) against /api/airports
 *  - Minimum 2 characters before first request fires
 *  - Loading / empty / error states
 *  - Full keyboard navigation (↑↓ Enter Escape Tab)
 *  - ARIA combobox / listbox semantics
 *  - Clear button when an airport is selected
 *  - Resolves an IATA code (e.g. from URL state) to a full display label on mount
 *  - Works for both origin and destination fields
 *
 * Contract:
 *  - `value`    — current IATA code controlled by the parent form
 *  - `onChange` — called with the new IATA code string (or "" when cleared)
 */

import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useId,
  type KeyboardEvent,
  type ChangeEvent,
} from 'react'
import { cn } from '@/lib/utils'
import type { AirportOption } from '@/lib/airport-types'

// ─── Types ────────────────────────────────────────────────────────────────────

type FetchStatus = 'idle' | 'loading' | 'results' | 'empty' | 'error'

export interface AirportComboboxProps {
  /** Controlled IATA code value from the parent form (e.g. "LIS"). */
  value:    string
  /** Called with the new IATA code on selection, or "" on clear. */
  onChange: (iataCode: string) => void
  /** Optional callback that also exposes the full AirportOption. */
  onSelect?: (airport: AirportOption | null) => void
  /** Field label — shown visually above the input unless hideLabel is true. */
  label:    string
  /** When true, the label is rendered as sr-only (accessible but not visible).
   *  Use this when the surrounding context already provides a visible label. */
  hideLabel?: boolean
  placeholder?: string
  required?: boolean
  /** Error message shown below the input. */
  error?:   string
  disabled?: boolean
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Display label shown in the input after an airport is selected. */
function toDisplayLabel(a: AirportOption): string {
  return `${a.city} — ${a.name}`
}

// ─── Component ────────────────────────────────────────────────────────────────

export function AirportCombobox({
  value,
  onChange,
  onSelect,
  label,
  hideLabel = false,
  placeholder = 'Cidade, aeroporto ou código (ex: LIS)',
  required  = false,
  error,
  disabled  = false,
}: AirportComboboxProps) {
  const uid       = useId()
  const inputId   = `${uid}-input`
  const listboxId = `${uid}-listbox`

  // ── State ──────────────────────────────────────────────────────────────────

  /** Text currently visible in the <input>. */
  const [query,       setQuery]       = useState('')
  const [fetchStatus, setFetchStatus] = useState<FetchStatus>('idle')
  const [results,     setResults]     = useState<AirportOption[]>([])
  /** Index of the keyboard-highlighted option (−1 = none). */
  const [activeIdx,   setActiveIdx]   = useState(-1)
  const [isOpen,      setIsOpen]      = useState(false)
  /** Full AirportOption currently selected (may be null if only IATA is known). */
  const [selected,    setSelected]    = useState<AirportOption | null>(null)

  // ── Refs ───────────────────────────────────────────────────────────────────

  const containerRef  = useRef<HTMLDivElement>(null)
  const inputRef      = useRef<HTMLInputElement>(null)
  const listRef       = useRef<HTMLUListElement>(null)
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const abortCtrl     = useRef<AbortController | null>(null)
  /** Prevents the initial-value resolver from running more than once. */
  const resolvedRef   = useRef(false)

  // ── Initial-value resolution ───────────────────────────────────────────────

  // When `value` arrives from URL state (e.g. "GRU"), resolve it to a full
  // AirportOption so the input shows "São Paulo — Guarulhos Airport" not "GRU".
  useEffect(() => {
    if (resolvedRef.current) return
    if (!value || !/^[A-Za-z]{3}$/.test(value)) return

    resolvedRef.current = true

    fetch(`/api/airports?q=${encodeURIComponent(value.toUpperCase())}&limit=5`)
      .then((r) => r.json() as Promise<{ data: AirportOption[] }>)
      .then(({ data }) => {
        const exact = data.find(
          (a) => a.iataCode === value.toUpperCase(),
        )
        if (exact) {
          setSelected(exact)
          setQuery(toDisplayLabel(exact))
        } else {
          // Unknown code — show it verbatim so the form remains valid
          setQuery(value.toUpperCase())
        }
      })
      .catch(() => {
        setQuery(value.toUpperCase())
      })
  }, []) // intentionally empty — runs once on mount to resolve initial IATA value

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
      const res  = await fetch(
        `/api/airports?q=${encodeURIComponent(q)}&limit=8`,
        { signal: abortCtrl.current.signal },
      )
      if (!res.ok) throw new Error(`HTTP ${res.status}`)

      const json = await res.json() as { data?: AirportOption[] }
      const airports = json.data ?? []
      setResults(airports)
      setFetchStatus(airports.length > 0 ? 'results' : 'empty')
      setActiveIdx(-1)
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return
      setFetchStatus('error')
    }
  }, [])

  // Debounce: only fire after 300 ms of silence, and only when no airport
  // is selected (avoids re-fetching when the display label is rendered).
  useEffect(() => {
    if (selected) return

    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => {
      void fetchResults(query)
    }, 300)

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
    }
  }, [query, selected, fetchResults])

  // ── Close on outside click ─────────────────────────────────────────────────

  useEffect(() => {
    function onOutside(e: MouseEvent) {
      if (!containerRef.current?.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [])

  // ── Scroll active item into view ───────────────────────────────────────────

  useEffect(() => {
    if (activeIdx >= 0 && listRef.current) {
      const item = listRef.current.children[activeIdx] as HTMLElement | undefined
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
    resolvedRef.current = false   // allow re-resolution if a new value comes in
    onChange('')
    onSelect?.(null)
    // Return focus to the input after clearing
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  // ── Input handlers ─────────────────────────────────────────────────────────

  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    const v = e.target.value
    setQuery(v)

    // Clear selection state so the dropdown fires again
    if (selected) {
      setSelected(null)
      onSelect?.(null)
    }

    // Keep the form IATA value in sync while the user types:
    // accept a 3-char uppercase string as a tentative code so existing
    // validation (which just checks length) passes while the user picks.
    const upper = v.trim().toUpperCase()
    if (/^[A-Z]{3}$/.test(upper)) {
      onChange(upper)
    } else {
      onChange('')
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!isOpen) {
      if (e.key === 'ArrowDown' && results.length > 0) {
        setIsOpen(true)
        setActiveIdx(0)
        e.preventDefault()
      }
      return
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setActiveIdx((i) => Math.min(i + 1, results.length - 1))
        break

      case 'ArrowUp':
        e.preventDefault()
        setActiveIdx((i) => Math.max(i - 1, -1))
        break

      case 'Enter':
        e.preventDefault()
        if (activeIdx >= 0) {
          const target = results[activeIdx]
          if (target) selectAirport(target)
        }
        break

      case 'Escape':
        e.preventDefault()
        setIsOpen(false)
        setActiveIdx(-1)
        // Restore the display label if an airport was already selected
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

      {/* ── Label ──────────────────────────────────────────────────────────── */}
      <label
        htmlFor={inputId}
        className={hideLabel ? 'sr-only' : 'mb-1 block text-xs font-medium text-muted-foreground'}
      >
        {label}
        {required && <span className="ml-0.5 text-red-500" aria-hidden>*</span>}
        {required && <span className="sr-only">(obrigatório)</span>}
      </label>

      {/* ── Input wrapper ───────────────────────────────────────────────────── */}
      <div
        className={cn(
          'relative flex items-center rounded-md border bg-background transition-colors',
          hasError   ? 'border-red-400'                   : 'border-border',
          !disabled  && 'focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-0',
          disabled   && 'pointer-events-none opacity-50',
        )}
      >
        {/* IATA badge — only shown when an airport is fully selected */}
        {selected && (
          <span
            className="ml-2.5 shrink-0 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-primary"
            aria-hidden
          >
            {selected.iataCode}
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
          onFocus={() => {
            if (!selected && results.length > 0) setIsOpen(true)
          }}
          onKeyDown={handleKeyDown}
          placeholder={selected ? '' : placeholder}
          className={cn(
            'min-w-0 flex-1 bg-transparent py-2 text-sm outline-none',
            'placeholder:text-muted-foreground',
            selected ? 'pl-2 pr-1' : 'px-3',
          )}
        />

        {/* Trailing area: spinner | clear button | search icon */}
        <div className="flex shrink-0 items-center pr-2.5">
          {fetchStatus === 'loading' && (
            <span
              className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-muted-foreground/40 border-t-primary"
              role="status"
              aria-label="A carregar aeroportos…"
            />
          )}

          {selected && !disabled && (
            <button
              type="button"
              aria-label="Limpar seleção"
              onClick={clearSelection}
              className={cn(
                'rounded p-0.5 text-muted-foreground transition-colors',
                'hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring',
              )}
            >
              {/* × icon */}
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
                <path
                  d="M1.5 1.5l11 11M12.5 1.5l-11 11"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          )}

          {!selected && fetchStatus !== 'loading' && (
            <svg
              width="14"
              height="14"
              viewBox="0 0 14 14"
              fill="none"
              className="text-muted-foreground/60"
              aria-hidden
            >
              <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.5" />
              <path
                d="M10 10l2.5 2.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          )}
        </div>
      </div>

      {/* ── Validation error ────────────────────────────────────────────────── */}
      {hasError && (
        <p id={`${inputId}-error`} className="mt-1 text-xs text-red-500" role="alert">
          {error}
        </p>
      )}

      {/* ── Dropdown ────────────────────────────────────────────────────────── */}
      {showDropdown && (
        <ul
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-label={`Sugestões de aeroporto para ${label}`}
          className={cn(
            'absolute top-full z-50 mt-1 w-full',
            'overflow-hidden rounded-md border border-border bg-background shadow-lg',
            'max-h-72 overflow-y-auto',
            // Ensure the dropdown is above adjacent form elements
            'min-w-[18rem]',
          )}
        >

          {/* Loading */}
          {fetchStatus === 'loading' && (
            <li
              role="option"
              aria-selected={false}
              className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground"
            >
              <span
                className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-muted-foreground/40 border-t-primary"
                aria-hidden
              />
              A carregar aeroportos…
            </li>
          )}

          {/* Empty */}
          {fetchStatus === 'empty' && (
            <li
              role="option"
              aria-selected={false}
              className="px-4 py-3 text-sm text-muted-foreground"
            >
              Nenhum aeroporto encontrado para{' '}
              <span className="font-medium text-foreground">"{query}"</span>
            </li>
          )}

          {/* Error */}
          {fetchStatus === 'error' && (
            <li
              role="option"
              aria-selected={false}
              className="px-4 py-3 text-sm text-red-500"
            >
              Não foi possível carregar sugestões. Verifique a ligação e tente de novo.
            </li>
          )}

          {/* Results */}
          {fetchStatus === 'results' &&
            results.map((airport, i) => {
              const isActive = i === activeIdx
              return (
                <li
                  key={airport.iataCode}
                  id={`${listboxId}-opt-${i}`}
                  role="option"
                  aria-selected={isActive}
                  // Use mousedown instead of click to fire before onBlur
                  onMouseDown={(e) => {
                    e.preventDefault()
                    selectAirport(airport)
                  }}
                  onMouseEnter={() => setActiveIdx(i)}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors',
                    isActive
                      ? 'bg-accent text-accent-foreground'
                      : 'hover:bg-accent/40',
                    i > 0 && 'border-t border-border/40',
                  )}
                >
                  {/* IATA badge */}
                  <span
                    className={cn(
                      'shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums',
                      isActive
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {airport.iataCode}
                  </span>

                  {/* Name + city/country */}
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-medium leading-tight">
                      {airport.name}
                    </span>
                    <span className="truncate text-xs leading-tight text-muted-foreground">
                      {airport.city}
                      {airport.country ? ` · ${airport.country}` : ''}
                    </span>
                  </span>
                </li>
              )
            })}
        </ul>
      )}
    </div>
  )
}
