/**
 * Probe script — testa a Travelpayouts API diretamente para diagnóstico.
 * Uso: pnpm --filter @farehunter/worker exec tsx src/tp-probe.ts
 */
import { config } from 'dotenv'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: resolve(__dirname, '../../../.env') })

const TOKEN  = process.env['TRAVELPAYOUTS_TOKEN']!
const BASE   = 'https://api.travelpayouts.com'

// Test with YYYY-MM-DD (exact format the adapter uses)
const routes = [
  { origin: 'GRU', destination: 'LIS', depart: '2026-09-01' },
  { origin: 'GRU', destination: 'CDG', depart: '2026-09-15' },
  { origin: 'GRU', destination: 'MIA', depart: '2026-10-01' },
  { origin: 'CGH', destination: 'REC', depart: '2026-08-10' },
]

for (const r of routes) {
  const params = new URLSearchParams({
    origin: r.origin,
    destination: r.destination,
    depart_date: r.depart,
    currency: 'usd',
  })
  const url = `${BASE}/v1/prices/cheap?${params}`
  const res = await fetch(url, { headers: { 'X-Access-Token': TOKEN } })
  const json = await res.json() as { success: boolean; data: Record<string, unknown>; currency: string; error?: string }
  const count = Object.keys(json.data ?? {}).length
  console.log(`${r.origin}→${r.destination} ${r.depart} | HTTP ${res.status} | success=${json.success} | error=${json.error ?? 'none'} | destinations=${count}`)
  if (count > 0) {
    console.log('  FULL data:', JSON.stringify(json.data))
  }
}
