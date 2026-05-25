import { chromium } from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'
chromium.use(StealthPlugin())

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'] })
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  locale: 'en-GB', timezoneId: 'Europe/Lisbon', viewport: { width: 1440, height: 900 },
})

const xhrs = []
ctx.on('response', async (resp) => {
  const u = resp.url()
  if (!u.includes('flytap') && !u.includes('tap.aero')) return
  const ct = resp.headers()['content-type'] ?? ''
  if (!ct.includes('json')) return
  try {
    const body = await resp.text()
    if (body.length < 80 || body.length > 1_500_000) return
    if (!/price|fare|amount|currency|flight|offer|availab|trip/i.test(body.substring(0, 1000))) return
    xhrs.push({ url: u, status: resp.status(), method: resp.request().method(), bodyLen: body.length, snip: body.substring(0, 500).replace(/\n/g, ' ') })
  } catch {}
})

const page = await ctx.newPage()
await page.goto('https://www.flytap.com/en-pt', { timeout: 40_000, waitUntil: 'domcontentloaded' })
await page.waitForTimeout(4_000)

// Kill cookie banner
await page.evaluate(() => {
  ['onetrust-consent-sdk', 'onetrust-pc-sdk'].forEach(id => { const el = document.getElementById(id); if (el) el.remove() })
  document.querySelectorAll('.onetrust-pc-dark-filter, [data-nosnippet="true"]').forEach(el => el.remove())
})

// One-way
await page.click('#tripType-option-1', { force: true, timeout: 6_000 }).catch(()=>{})
await page.waitForTimeout(600)

// ORIGIN: Porto
console.log('Origin = Porto...')
const origin = page.locator('input[placeholder="Choose Origin"]')
await origin.click({ force: true })
await page.waitForTimeout(400)
await page.keyboard.press('Control+A'); await page.keyboard.press('Delete')
await page.keyboard.type('Porto', { delay: 100 })
await page.waitForTimeout(1800)
await page.keyboard.press('ArrowDown'); await page.waitForTimeout(200)
await page.keyboard.press('Enter')
await page.waitForTimeout(800)
console.log('  Origin =', await origin.inputValue())

// DESTINATION: Recife
console.log('Destination = Recife...')
const dest = page.locator('input[placeholder="Choose Destination"]')
await dest.click({ force: true })
await page.waitForTimeout(400)
await page.keyboard.press('Control+A'); await page.keyboard.press('Delete')
await page.keyboard.type('Recife', { delay: 100 })
await page.waitForTimeout(1800)
await page.keyboard.press('ArrowDown'); await page.waitForTimeout(200)
await page.keyboard.press('Enter')
await page.waitForTimeout(800)
console.log('  Dest =', await dest.inputValue())

// DATES: Open calendar, navigate to Nov 2026, click day 28
console.log('Opening calendar...')
const calendarBtn = page.locator('[aria-label="Open calendar"], [role="button"]:has-text("Select Dates")').first()
await calendarBtn.click({ force: true, timeout: 6_000 }).catch(e => console.log('calendar err:', e.message.substring(0,50)))
await page.waitForTimeout(1500)

// Look for what calendar widget shows
const calInfo = await page.evaluate(() => {
  const popover = document.querySelector('[data-radix-popper-content-wrapper], [role="dialog"], [data-state="open"]')
  if (!popover) return { found: false }
  // List visible day buttons + month headers
  const buttons = Array.from(popover.querySelectorAll('button')).slice(0, 100)
  const months = Array.from(popover.querySelectorAll('h2, h3, [class*="caption"], [class*="month"]')).slice(0, 8)
    .map(el => (el.textContent || '').trim()).filter(Boolean)
  const nav = Array.from(popover.querySelectorAll('[aria-label*="next" i], [aria-label*="prev" i]'))
    .map(el => ({ aria: el.getAttribute('aria-label'), text: (el.textContent||'').trim().substring(0,20) }))
  return {
    found: true,
    btnCount: buttons.length,
    months: months,
    nav: nav.slice(0, 4),
    sampleBtns: buttons.slice(0, 8).map(b => ({ aria: b.getAttribute('aria-label'), text: (b.textContent||'').trim().substring(0,15) })),
  }
})
console.log('Calendar info:', JSON.stringify(calInfo, null, 1).substring(0, 1200))

await browser.close()
