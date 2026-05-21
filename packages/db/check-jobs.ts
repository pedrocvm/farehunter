import { PrismaClient } from '@prisma/client'

const p = new PrismaClient()

const jobs = await p.searchJob.findMany({
  select: { id: true, status: true, resultsFound: true, errorMessage: true },
  where: { adapter: { name: 'travelpayouts' } },
})
console.log('\n=== travelpayouts jobs ===')
for (const j of jobs) console.log(` ${j.status.padEnd(10)} resultsFound=${j.resultsFound ?? 'null'} error=${j.errorMessage ?? 'none'}`)

const fares = await p.fareResult.findMany({
  select: { id: true, source: true, routeId: true, price: true, currency: true, airlineCode: true, status: true },
  where: { source: 'travelpayouts' },
})
console.log(`\n=== FareResults from travelpayouts: ${fares.length} ===`)
for (const f of fares) console.log(` ${f.airlineCode} ${f.price} ${f.currency} ${f.status}`)

const total = await p.fareResult.count()
console.log(`\nTotal FareResults in DB: ${total}`)

await p.$disconnect()
