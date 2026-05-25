import { chromium } from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'
chromium.use(StealthPlugin())

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] })
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  locale: 'en-GB', timezoneId: 'Europe/Lisbon', viewport: { width: 1600, height: 1100 },
})

const calendarReqs = []
ctx.on('request', (req) => {
  if (req.url().includes('/api/calendar')) {
    calendarReqs.push({
      phase: 'req',
      url: req.url(),
      method: req.method(),
      headers: req.headers(),
      postData: req.postData(),
    })
  }
})
ctx.on('response', async (resp) => {
  if (!resp.url().includes('/api/calendar')) return
  try {
    const body = await resp.text()
    calendarReqs.push({
      phase: 'resp',
      url: resp.url(),
      status: resp.status(),
      bodyLen: body.length,
      body,
    })
  } catch {}
})

const page = await ctx.newPage()
await page.goto('https://www.flytap.com/en-pt', { timeout: 40_000, waitUntil: 'domcontentloaded' })
await page.waitForTimeout(4_000)
await page.evaluate(() => {
  ['onetrust-consent-sdk', 'onetrust-pc-sdk'].forEach(id => { const el = document.getElementById(id); if (el) el.remove() })
  document.querySelectorAll('.onetrust-pc-dark-filter, [data-nosnippet="true"]').forEach(el => el.remove())
})

await page.click('#tripType-option-1', { force: true }).catch(()=>{})
await page.waitForTimeout(500)

// Origin OPO
await page.locator('input[placeholder="Choose Origin"]').click({ force: true })
await page.waitForTimeout(400)
await page.keyboard.press('Control+A'); await page.keyboard.press('Delete')
await page.keyboard.type('Porto', { delay: 100 })
await page.waitForTimeout(1500)
await page.keyboard.press('ArrowDown'); await page.waitForTimeout(200); await page.keyboard.press('Enter')
await page.waitForTimeout(700)

// Dest REC
await page.locator('input[placeholder="Choose Destination"]').click({ force: true })
await page.waitForTimeout(400)
await page.keyboard.press('Control+A'); await page.keyboard.press('Delete')
await page.keyboard.type('Recife', { delay: 100 })
await page.waitForTimeout(1500)
await page.keyboard.press('ArrowDown'); await page.waitForTimeout(200); await page.keyboard.press('Enter')
await page.waitForTimeout(700)

// Open calendar — this triggers calendar XHR
await page.click('[aria-label="Open calendar"]', { force: true })
await page.waitForTimeout(3000)

console.log(`\n=== Calendar API events captured: ${calendarReqs.length} ===\n`)
for (const e of calendarReqs) {
  if (e.phase === 'req') {
    console.log('--- REQUEST ---')
    console.log('URL:', e.url)
    console.log('Method:', e.method)
    console.log('Content-Type header:', e.headers['content-type'])
    console.log('X-Auth header:', e.headers['x-auth'] || e.headers['authorization'] || '(none)')
    console.log('Cookie length:', (e.headers.cookie || '').length)
    console.log('PostData:', e.postData)
  } else {
    console.log('--- RESPONSE ---')
    console.log('URL:', e.url)
    console.log('Status:', e.status, '| len:', e.bodyLen)
    console.log('Body (first 2500):', e.body.substring(0, 2500))
  }
  console.log()
}

await browser.close()
