/**
 * Cria SearchJobs PENDING para o adapter travelpayouts cobrindo
 * todas as 14 rotas × meses 2026-06 a 2026-12.
 *
 * Uso:
 *   pnpm --filter @farehunter/db exec tsx seed-jobs.ts
 */
import { config } from 'dotenv'
import { resolve } from 'path'
import { fileURLToPath } from 'url'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
config({ path: resolve(__dirname, '.env') })

import { PrismaClient } from '@prisma/client'

const p = new PrismaClient()

const tpAdapter = await p.sourceAdapter.findUnique({ where: { name: 'travelpayouts' } })
if (!tpAdapter) {
  console.error('Adapter travelpayouts não encontrado. Rode o seed primeiro.')
  process.exit(1)
}

// All 14 seeded routes
const ROUTES = [
  'OPO-CDG', 'OPO-MAD', 'OPO-LHR', 'OPO-BCN', 'OPO-FRA',
  'LIS-JFK', 'LIS-GRU',
  'VGO-CDG',
  'GRU-LIS', 'GRU-BCN', 'GRU-CDG', 'GRU-MIA', 'GRU-EZE',
  'CGH-REC',
]

// Month start dates for 2026-06 through 2026-12
const MONTHS = [
  '2026-06-01', '2026-07-01', '2026-08-01',
  '2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01',
]

// Delete existing PENDING + FAILED jobs to avoid duplicates
const deleted = await p.searchJob.deleteMany({
  where: {
    adapterId: tpAdapter.id,
    status: { in: ['PENDING', 'FAILED'] },
  },
})
console.log(`Removidos ${deleted.count} jobs antigos (PENDING/FAILED) do travelpayouts`)

let created = 0
let skipped = 0

for (const routeKey of ROUTES) {
  const [origin, dest] = routeKey.split('-') as [string, string]
  const route = await p.route.findUnique({
    where: { originCode_destinationCode: { originCode: origin, destinationCode: dest } },
  })
  if (!route) {
    console.warn(`  ⚠ Rota ${routeKey} não encontrada na DB — pulando`)
    skipped++
    continue
  }

  for (const dateStr of MONTHS) {
    const departureDate = new Date(`${dateStr}T00:00:00Z`)
    // Priority: GRU routes highest, OPO high, others normal
    const priority = origin === 'GRU' ? 10 : origin === 'LIS' ? 8 : origin === 'OPO' ? 7 : 5

    await p.searchJob.create({
      data: {
        routeId: route.id,
        adapterId: tpAdapter.id,
        status: 'PENDING',
        cabinClass: 'ECONOMY',
        tripType: 'ONE_WAY',
        departureDateMin: departureDate,
        departureDateMax: departureDate,
        priority,
      },
    })
    created++
  }

  console.log(`  ✓ ${routeKey} — ${MONTHS.length} jobs criados`)
}

await p.$disconnect()
console.log(`\nPronto. ${created} jobs criados, ${skipped} rotas puladas.`)
console.log('Execute o worker para processar:')
console.log('  WORKER_RUN_ONCE=true FARE_PROVIDER=travelpayouts pnpm --filter @farehunter/worker dev')
