'use client'

import { useState, useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { AirportCombobox } from '@/components/airport-combobox'
import { useCurrency } from '@/contexts/currency-context'
import { SUPPORTED_CURRENCIES, type SupportedCurrency } from '@/lib/currency'

// ─── Types ────────────────────────────────────────────────────────────────────

type Settings = {
  /** Ordered list of preferred origin airports (IATA codes). First is primary. */
  preferredAirports:         string[]
  baggagePreference:         string
  acceptAlternativeAirports: boolean
  minAlertScore:             number
  localAiEnabled:            boolean
  telegramEnabled:           boolean
}

const MAX_AIRPORTS = 5

const DEFAULTS: Settings = {
  preferredAirports:         [],
  baggagePreference:         'any',
  acceptAlternativeAirports: true,
  minAlertScore:             75,
  localAiEnabled:            false,
  telegramEnabled:           false,
}

export const STORAGE_KEY = 'fh_settings'

// ─── Persistence ──────────────────────────────────────────────────────────────

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULTS
    const parsed = JSON.parse(raw) as Partial<Settings> & { defaultAirport?: string }

    // Migrate old single-airport field → array
    if (parsed.defaultAirport && !parsed.preferredAirports?.length) {
      parsed.preferredAirports = [parsed.defaultAirport]
    }

    return { ...DEFAULTS, ...parsed }
  } catch {
    return DEFAULTS
  }
}

function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s))
  } catch {
    // storage quota or SSR — silently ignore
  }
}

// ─── Shared field styles ──────────────────────────────────────────────────────

const inputCls =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50'

const selectCls = inputCls

const CURRENCY_LABELS: Record<SupportedCurrency, string> = {
  BRL: 'BRL — Real brasileiro',
  USD: 'USD — Dólar americano',
  EUR: 'EUR — Euro',
  GBP: 'GBP — Libra esterlina',
}

// ─── Layout components ────────────────────────────────────────────────────────

function FieldGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="border-b border-border px-5 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
      </div>
      <div className="divide-y divide-border">{children}</div>
    </section>
  )
}

function Field({
  label,
  description,
  children,
}: {
  label:        string
  description?: string
  children:     React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      <div className="sm:w-72 shrink-0">{children}</div>
    </div>
  )
}

function Toggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked:  boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  label:    string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
        checked ? 'bg-primary' : 'bg-muted',
        disabled && 'cursor-not-allowed opacity-40',
      )}
    >
      <span
        className={cn(
          'inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
          checked ? 'translate-x-5' : 'translate-x-0.5',
        )}
      />
    </button>
  )
}

function ComingSoon() {
  return (
    <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
      Em breve
    </span>
  )
}

// ─── Multi-airport field ──────────────────────────────────────────────────────

/**
 * Manages an ordered list of up to MAX_AIRPORTS origin airports.
 * The first slot is required; the rest are optional and removable.
 * Internally, `slots` is the list of IATA codes currently in the UI
 * (may contain "" for a freshly-added empty slot).
 */
function PreferredAirportsField({
  airports,
  onChange,
}: {
  airports: string[]
  onChange: (airports: string[]) => void
}) {
  // slots = currently rendered rows; can include one trailing "" for a new picker
  const [slots, setSlots] = useState<string[]>(
    airports.length > 0 ? airports : [''],
  )

  // Guard: once the user has interacted (added/removed/typed), stop syncing
  // from the parent prop so that an in-progress empty slot is never reset.
  const hasInteracted = useRef(false)

  // Sync when parent changes (e.g. loaded from localStorage on first hydration),
  // but ONLY before the user has touched the field.
  useEffect(() => {
    if (hasInteracted.current) return
    setSlots(airports.length > 0 ? airports : [''])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [airports.join(',')])

  function updateSlot(idx: number, code: string) {
    hasInteracted.current = true
    const next = slots.map((s, i) => (i === idx ? code : s))
    setSlots(next)
    onChange(next.filter(Boolean))
  }

  function removeSlot(idx: number) {
    hasInteracted.current = true
    const next = slots.filter((_, i) => i !== idx)
    setSlots(next.length > 0 ? next : [''])
    onChange(next.filter(Boolean))
  }

  function addSlot() {
    if (slots.filter(Boolean).length >= MAX_AIRPORTS) return
    hasInteracted.current = true
    setSlots((prev) => [...prev, ''])
  }

  const filledCount = slots.filter(Boolean).length
  const canAdd      = filledCount < MAX_AIRPORTS

  return (
    <div className="space-y-2">
      {slots.map((code, idx) => {
        const isFirst   = idx === 0
        const label     = isFirst ? 'Aeroporto principal' : `Aeroporto ${idx + 1}`
        const placeholder = isFirst
          ? 'Origem principal (obrigatória)'
          : 'Origem adicional (opcional)'

        return (
          <div key={idx} className="flex items-center gap-2">
            {/* Order badge */}
            <span
              className={cn(
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                isFirst
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground',
              )}
            >
              {idx + 1}
            </span>

            <div className="flex-1">
              <AirportCombobox
                value={code}
                onChange={(c) => updateSlot(idx, c)}
                label={label}
                hideLabel
                placeholder={placeholder}
                required={isFirst}
              />
            </div>

            {/* Remove button — not shown on first slot */}
            {!isFirst && (
              <button
                type="button"
                aria-label={`Remover ${label}`}
                onClick={() => removeSlot(idx)}
                className="rounded p-1 text-muted-foreground transition-colors hover:text-destructive focus:outline-none focus:ring-2 focus:ring-ring"
              >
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
          </div>
        )
      })}

      {canAdd && (
        <button
          type="button"
          onClick={addSlot}
          className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
            <path
              d="M7 1v12M1 7h12"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          Adicionar aeroporto ({filledCount}/{MAX_AIRPORTS})
        </button>
      )}
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export function SettingsForm() {
  const { currency, setCurrency } = useCurrency()
  const [settings, setSettings]   = useState<Settings>(DEFAULTS)
  const [saved, setSaved]         = useState(false)

  // Hydrate from localStorage after first render (avoids SSR mismatch)
  useEffect(() => {
    setSettings(loadSettings())
  }, [])

  function set<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSaved(false)
    setSettings((prev) => ({ ...prev, [key]: value }))
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault()
    saveSettings(settings)
    setSaved(true)
    setTimeout(() => setSaved(false), 3000)
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">

      {/* Preferências de busca */}
      <FieldGroup title="Preferências de busca">

        <Field
          label="Aeroportos de origem"
          description={`Suas origens para buscas e alertas, em ordem de prioridade. Primeiro é obrigatório; até ${MAX_AIRPORTS} no total.`}
        >
          <PreferredAirportsField
            airports={settings.preferredAirports}
            onChange={(airports) => set('preferredAirports', airports)}
          />
        </Field>

        <Field
          label="Moeda padrão"
          description="Todos os preços são convertidos e exibidos nesta moeda."
        >
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as SupportedCurrency)}
            className={selectCls}
          >
            {SUPPORTED_CURRENCIES.map((c) => (
              <option key={c} value={c}>{CURRENCY_LABELS[c]}</option>
            ))}
          </select>
        </Field>

        <Field
          label="Preferência de bagagem"
          description="Tipo de bagagem mínima para incluir nas buscas."
        >
          <select
            value={settings.baggagePreference}
            onChange={(e) => set('baggagePreference', e.target.value)}
            className={selectCls}
          >
            <option value="any">Qualquer (sem filtro)</option>
            <option value="hand">Somente bagagem de mão</option>
            <option value="10kg">Mínimo 10 kg</option>
            <option value="23kg">Mínimo 23 kg</option>
            <option value="32kg">Mínimo 32 kg</option>
          </select>
        </Field>

        <Field
          label="Aceitar aeroportos alternativos"
          description="Incluir aeroportos próximos à origem/destino preferido."
        >
          <Toggle
            checked={settings.acceptAlternativeAirports}
            onChange={(v) => set('acceptAlternativeAirports', v)}
            label="Aceitar aeroportos alternativos"
          />
        </Field>
      </FieldGroup>

      {/* Alertas */}
      <FieldGroup title="Alertas">
        <Field
          label="Score mínimo de alerta"
          description="Só recebe alertas para ofertas com score de oportunidade acima deste valor (0–100)."
        >
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={settings.minAlertScore}
              onChange={(e) => set('minAlertScore', Number(e.target.value))}
              className="flex-1 accent-primary"
            />
            <span className="w-10 text-right text-sm font-bold tabular-nums">
              {settings.minAlertScore}
            </span>
          </div>
        </Field>
      </FieldGroup>

      {/* Integrações */}
      <FieldGroup title="Integrações">
        <Field label="IA local" description="Usar modelo de IA no dispositivo para scoring personalizado.">
          <div className="flex items-center gap-3">
            <Toggle checked={settings.localAiEnabled} onChange={(v) => set('localAiEnabled', v)} disabled label="Ativar IA local" />
            <ComingSoon />
          </div>
        </Field>
        <Field label="Notificações via Telegram" description="Receber alertas de ofertas diretamente no Telegram.">
          <div className="flex items-center gap-3">
            <Toggle checked={settings.telegramEnabled} onChange={(v) => set('telegramEnabled', v)} disabled label="Ativar Telegram" />
            <ComingSoon />
          </div>
        </Field>
      </FieldGroup>

      {/* Footer */}
      <div className="flex items-center justify-end gap-3">
        {saved && <p className="text-sm font-medium text-emerald-600">Configurações salvas!</p>}
        <button
          type="submit"
          className="rounded-md bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Salvar configurações
        </button>
      </div>
    </form>
  )
}
