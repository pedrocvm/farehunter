import { chromium } from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'
chromium.use(StealthPlugin())

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'] })
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  locale: 'en-GB', timezoneId: 'Europe/Lisbon', viewport: { width: 1600, height: 1100 },
})

const xhrs = []
ctx.on('response', async (resp) => {
  const u = resp.url()
  if (!u.includes('flytap') && !u.includes('tap.aero')) return
  const ct = resp.headers()['content-type'] ?? ''
  if (!ct.includes('json')) return
  try {
    const body = await resp.text()
    if (body.length < 100 || body.length > 2_000_000) return
    if (!/price|fare|amount|flight|offer|availab|trip|journey/i.test(body.substring(0, 2000))) return
    xhrs.push({ url: u, status: resp.status(), method: resp.request().method(), bodyLen: body.length, snip: body.substring(0, 500).replace(/\n/g, ' ') })
  } catch {}
})

const page = await ctx.newPage()
console.log('Loading TAP...')
await page.goto('https://www.flytap.com/en-pt', { timeout: 40_000, waitUntil: 'domcontentloaded' })
await page.waitForTimeout(4_000)

await page.evaluate(() => {
  ['onetrust-consent-sdk', 'onetrust-pc-sdk'].forEach(id => { const el = document.getElementById(id); if (el) el.remove() })
  document.querySelectorAll('.onetrust-pc-dark-filter, [data-nosnippet="true"]').forEach(el => el.remove())
})

// One-way
await page.click('#tripType-option-1', { force: true }).catch(()=>{})
await page.waitForTimeout(500)

// Origin
console.log('→ Origin Porto')
await page.locator('input[placeholder="Choose Origin"]').click({ force: true })
await page.waitForTimeout(400)
await page.keyboard.press('Control+A'); await page.keyboard.press('Delete')
await page.keyboard.type('Porto', { delay: 100 })
await page.waitForTimeout(1500)
await page.keyboard.press('ArrowDown'); await page.waitForTimeout(200); await page.keyboard.press('Enter')
await page.waitForTimeout(700)

// Destination
console.log('→ Destination Recife')
await page.locator('input[placeholder="Choose Destination"]').click({ force: true })
await page.waitForTimeout(400)
await page.keyboard.press('Control+A'); await page.keyboard.press('Delete')
await page.keyboard.type('Recife', { delay: 100 })
await page.waitForTimeout(1500)
await page.keyboard.press('ArrowDown'); await page.waitForTimeout(200); await page.keyboard.press('Enter')
await page.waitForTimeout(700)

// Open calendar
console.log('→ Open calendar')
await page.click('[aria-label="Open calendar"]', { force: true })
await page.waitForTimeout(1500)

// Type date directly in DD/MM/YYYY input
console.log('→ Type date 28/11/2026')
const dateInput = page.locator('input[placeholder="DD/MM/YYYY"]').first()
console.log('  date input count:', await dateInput.count())
await dateInput.click({ force: true })
await page.waitForTimeout(300)
await page.keyboard.type('28/11/2026', { delay: 80 })
await page.waitForTimeout(800)
// Press Tab or Escape to close popover
await page.keyboard.press('Escape')
await page.waitForTimeout(800)

// Click Search
console.log('→ Click Search')
await page.click('button[type="submit"]:has-text("Search")', { force: true, timeout: 5_000 }).catch(e => console.log('  err:', e.message.substring(0, 80)))

// Wait for navigation OR XHR with prices
await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => console.log('  networkidle timeout (OK)'))
await page.waitForTimeout(5_000)

console.log(`\nFinal URL: ${page.url().substring(0, 150)}`)
console.log(`XHRs captured (with fare keywords): ${xhrs.length}`)
for (const x of xhrs.slice(0, 10)) {
  console.log(`  ${x.status} ${x.method} ${x.url.substring(0, 140)}`)
  console.log(`    ${x.bodyLen}b: ${x.snip.substring(0, 300)}`)
}

// If we navigated, look at the search-results page for prices in DOM too
if (page.url().includes('booking') || page.url().includes('availability') || page.url().includes('select-flight') || page.url().includes('select-fare')) {
  console.log('\nLooks like we navigated to results page. Looking for prices in DOM...')
  const prices = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('*'))
      .filter(el => /€\s*[\d,. ]+/.test(el.textContent || ''))
      .slice(0, 10)
      .map(el => (el.textContent || '').trim().substring(0, 80))
  })
  console.log('Price text samples:', prices)
}

await browser.close()
