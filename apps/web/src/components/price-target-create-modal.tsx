'use client'

import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { AirportCombobox } from '@/components/airport-combobox'
import { useCurrency } from '@/contexts/currency-context'

export type CreatePriceTargetInput = {
  origin:       string
  destination:  string
  targetPrice:  number
  currency:     string
  cabinClass?:  string
}

type Props = {
  onClose:  () => void
  onCreate: (input: CreatePriceTargetInput) => void
}

type Fields = {
  origin:      string
  destination: string
  targetPrice: string
  cabinClass:  string
}

type Errors = {
  origin?:      string
  destination?: string
  targetPrice?: string
}

const EMPTY: Fields = {
  origin:      '',
  destination: '',
  targetPrice: '',
  cabinClass:  'Economy',
}

const CABIN_CLASSES = ['Economy', 'Premium Economy', 'Business', 'First']

const inputBase =
  'w-full rounded-md border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring'

function validate(f: Fields): Errors {
  const errors: Errors = {}
  if (!f.origin.trim() || !/^[A-Z]{3}$/.test(f.origin))
    errors.origin = 'Origem obrigatória (código IATA de 3 letras).'
  if (!f.destination.trim() || !/^[A-Z]{3}$/.test(f.destination))
    errors.destination = 'Destino obrigatório (código IATA de 3 letras).'
  if (f.origin && f.destination && f.origin === f.destination)
    errors.destination = 'Origem e destino não podem ser iguais.'
  if (!f.targetPrice || Number(f.targetPrice) <= 0)
    errors.targetPrice = 'Preço alvo deve ser positivo.'
  return errors
}

export function PriceTargetCreateModal({ onClose, onCreate }: Props) {
  const { currency } = useCurrency()
  const [fields, setFields] = useState<Fields>(EMPTY)
  const [errors, setErrors] = useState<Errors>({})
  const [loading, setLoading] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    panelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  function set(key: keyof Fields, value: string) {
    setFields((prev) => ({ ...prev, [key]: value }))
    if (errors[key as keyof Errors]) setErrors((prev) => ({ ...prev, [key]: undefined }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const normalized = {
      ...fields,
      origin:      fields.origin.toUpperCase(),
      destination: fields.destination.toUpperCase(),
    }
    const errs = validate(normalized)
    if (Object.keys(errs).length > 0) { setErrors(errs); return }

    setLoading(true)
    try {
      onCreate({
        origin:      normalized.origin,
        destination: normalized.destination,
        targetPrice: Number(normalized.targetPrice),
        currency,
        cabinClass:  normalized.cabinClass || undefined,
      })
      onClose()
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      role="dialog"
      aria-modal="true"
      aria-label="Nova meta de preço"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="w-full max-w-md rounded-xl bg-background shadow-2xl outline-none"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="font-semibold">Nova meta de preço</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M2 2l12 12M14 2L2 14" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
            </svg>
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} noValidate className="space-y-4 p-6">
          {/* Rota */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <AirportCombobox
              value={fields.origin}
              onChange={(code) => set('origin', code)}
              label="Origem"
              required
              error={errors.origin}
            />
            <AirportCombobox
              value={fields.destination}
              onChange={(code) => set('destination', code)}
              label="Destino"
              required
              error={errors.destination}
            />
          </div>

          {/* Preço e classe */}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium">
                Preço alvo ({currency}) <span className="text-destructive">*</span>
              </label>
              <input
                type="number"
                min={1}
                step={50}
                placeholder="Ex: 1500"
                value={fields.targetPrice}
                onChange={(e) => set('targetPrice', e.target.value)}
                className={cn(inputBase, errors.targetPrice ? 'border-destructive' : 'border-border')}
                aria-invalid={!!errors.targetPrice}
              />
              {errors.targetPrice && (
                <p className="text-xs text-destructive" role="alert">{errors.targetPrice}</p>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium">Classe</label>
              <select
                value={fields.cabinClass}
                onChange={(e) => set('cabinClass', e.target.value)}
                className={cn(inputBase, 'border-border')}
              >
                {CABIN_CLASSES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Ações */}
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-muted transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-60"
            >
              {loading ? 'Criando…' : 'Criar meta'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
