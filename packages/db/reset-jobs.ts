/**
 * Recria os SearchJobs PENDING para o adapter travelpayouts.
 * Útil para re-executar o worker após corrigir bugs no adapter.
 */
import { PrismaClient } from '@prisma/client'

const p = new PrismaClient()

const tpAdapter = await p.sourceAdapter.findUnique({ where: { name: 'travelpayouts' } })
if (!tpAdapter) { console.error('Adapter travelpayouts não encontrado. Rode o seed primeiro.'); process.exit(1) }

// Deleta jobs COMPLETED do travelpayouts para recriar como PENDING
const deleted = await p.searchJob.deleteMany({
  where: { adapterId: tpAdapter.id, status: 'COMPLETED' },
})
console.log(`Deletados ${deleted.count} jobs COMPLETED do travelpayouts`)

const pendingRoutes = [
  { key: 'GRU-LIS', date: '2026-09-01', priority: 10 },
  { key: 'GRU-CDG', date: '2026-09-15', priority: 9  },
  { key: 'GRU-MIA', date: '2026-10-01', priority: 8  },
  { key: 'GRU-BCN', date: '2026-09-01', priority: 7  },
  { key: 'GRU-EZE', date: '2026-08-15', priority: 6  },
  { key: 'CGH-REC', date: '2026-08-10', priority: 9  },
]

for (const { key, date, priority } of pendingRoutes) {
  const [origin, dest] = key.split('-') as [string, string]
  const route = await p.route.findUnique({
    where: { originCode_destinationCode: { originCode: origin, destinationCode: dest } },
  })
  if (!route) { console.warn(`Rota ${key} não encontrada`); continue }

  await p.searchJob.create({
    data: {
      routeId: route.id,
      adapterId: tpAdapter.id,
      status: 'PENDING',
      cabinClass: 'ECONOMY',
      tripType: 'ONE_WAY',
      departureDateMin: new Date(`${date}T00:00:00Z`),
      departureDateMax: new Date(`${date}T00:00:00Z`),
      priority,
    },
  })
  console.log(`  PENDING criado: ${key} ${date}`)
}

await p.$disconnect()
console.log('Pronto. Execute o worker para processar.')
