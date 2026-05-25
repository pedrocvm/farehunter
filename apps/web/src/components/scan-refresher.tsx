'use client'

/**
 * ScanRefresher
 *
 * Invisible component that fires POST /api/scan/trigger on mount.
 * If the scanner starts (status: 'started'), polls every 30 s until
 * data is fresh, then reloads the page to show updated deals.
 *
 * The user sees a small floating badge while the scan is running.
 */

import { useEffect, useState, useCallback } from 'react'

type ScanStatus = 'idle' | 'checking' | 'running' | 'fresh' | 'error'

export function ScanRefresher() {
  const [status, setStatus] = useState<ScanStatus>('idle')

  const triggerScan = useCallback(async () => {
    setStatus('checking')
    try {
      const res  = await fetch('/api/scan/trigger', { method: 'POST' })
      const body = await res.json() as { status?: string; ageMinutes?: number }

      if (body.status === 'started') {
        setStatus('running')
        // Poll until data is fresh, then hard-reload to show new deals
        const poll = setInterval(async () => {
          try {
            const r = await fetch('/api/scan/trigger', { method: 'POST' })
            const b = await r.json() as { status?: string }
            if (b.status === 'fresh') {
              clearInterval(poll)
              setStatus('fresh')
              // Brief pause so the user sees "concluído", then reload
              setTimeout(() => window.location.reload(), 1_500)
            }
          } catch { /* network hiccup — keep polling */ }
        }, 30_000)
        return
      }

      // 'fresh' or 'running' — nothing to do
      setStatus('idle')
    } catch {
      setStatus('error')
    }
  }, [])

  useEffect(() => {
    triggerScan()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (status === 'idle' || status === 'checking' || status === 'error') return null

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-full bg-slate-800 px-4 py-2 text-sm font-medium text-white shadow-lg"
    >
      {status === 'running' && (
        <>
          <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
          A actualizar ofertas…
        </>
      )}
      {status === 'fresh' && (
        <>
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          Ofertas actualizadas ✓
        </>
      )}
    </div>
  )
}
