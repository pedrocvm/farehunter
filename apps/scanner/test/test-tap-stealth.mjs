import { chromium } from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'

chromium.use(StealthPlugin())

const browser = await chromium.launch({
  headless: true,
  args: [
    '--disable-blink-features=AutomationControlled',
    '--disable-features=IsolateOrigins,site-per-process',
    '--no-sandbox',
  ],
})
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  locale: 'pt-PT',
  timezoneId: 'Europe/Lisbon',
  viewport: { width: 1440, height: 900 },
  extraHTTPHeaders: {
    'Accept-Language': 'pt-PT,pt;q=0.9,en;q=0.8',
  },
})

// Capture ALL flytap responses
const all = []
ctx.on('response', async (resp) => {
  const u = resp.url()
  if (!u.includes('flytap') && !u.includes('tap.aero')) return
  const ct = resp.headers()['content-type'] ?? ''
  if (!ct.includes('json')) return
  try {
    const body = await resp.text()
    if (body.length < 50 || body.length > 500_000) return
    all.push({ url: u, status: resp.status(), method: resp.request().method(), bodyLen: body.length, snip: body.substring(0, 350).replace(/\n/g, ' ') })
  } catch {}
})

const page = await ctx.newPage()
console.log('Loading TAP homepage with stealth...')

await page.goto('https://www.flytap.com/en-pt', { timeout: 40_000, waitUntil: 'domcontentloaded' })
await page.waitForTimeout(5_000)

// Check if Cloudflare challenge page
const title = await page.title()
const isChallenge = await page.evaluate(`
  document.body.innerText.includes('challenge') || 
  document.body.innerText.includes('verify') || 
  document.body.innerText.includes('checking') ||
  document.body.innerText.toLowerCase().includes('cloudflare')
`)
console.log(`Title: ${title}`)
console.log(`Cloudflare challenge: ${isChallenge}`)

// Try to interact with the form
console.log('\nLooking for search form...')
const fromInput = page.locator('input[placeholder*="Choose Origin"], input[name*="origin"]').first()
const fromCount = await fromInput.count()
console.log(`From input found: ${fromCount}`)

if (fromCount > 0) {
  await fromInput.click()
  await fromInput.fill('Porto')
  await page.waitForTimeout(2_000)

  // Find suggestions
  const opts = await page.locator('[role="option"], li[data-airport-code], li[role="menuitem"]').all()
  console.log(`Suggestions appeared: ${opts.length}`)
  if (opts.length > 0) {
    // Click first one matching "Porto"
    for (const o of opts.slice(0, 5)) {
      const txt = await o.textContent().catch(() => '')
      if (txt && txt.toLowerCase().includes('porto')) {
        await o.click()
        console.log('Clicked Porto suggestion')
        break
      }
    }
  }
}

await page.waitForTimeout(2_000)

console.log(`\nFlyTAP JSON responses captured: ${all.length}`)
for (const e of all.slice(0, 8)) {
  console.log(`  ${e.status} ${e.method} ${e.url.substring(0, 130)}`)
  console.log(`    ${e.bodyLen}b: ${e.snip.substring(0, 220)}`)
}

await browser.close()
