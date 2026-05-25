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
  if (!u.includes('flytap') && !u.includes('tap.aero') && !u.includes('booking.flytap')) return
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

// FORCE-REMOVE OneTrust cookie consent overlay
await page.evaluate(() => {
  ['onetrust-consent-sdk', 'onetrust-pc-sdk', 'ensBannerBG'].forEach(id => {
    const el = document.getElementById(id); if (el) el.remove()
  })
  document.querySelectorAll('.onetrust-pc-dark-filter, [class*="onetrust"], [data-nosnippet="true"]').forEach(el => el.remove())
})
await page.waitForTimeout(500)

// Click One-way radio (id is stable)
await page.click('#tripType-option-1', { force: true, timeout: 6_000 }).catch(e => console.log('oneway err:', e.message.substring(0,50)))
await page.waitForTimeout(800)

// Clear default origin and type Porto
console.log('Filling origin = Porto...')
const origin = page.locator('input[placeholder="Choose Origin"]')
await origin.click({ force: true, timeout: 8_000 })
await page.waitForTimeout(400)
await page.keyboard.press('Control+A')
await page.keyboard.press('Delete')
await page.keyboard.type('Porto', { delay: 110 })
await page.waitForTimeout(1800)

// Find ANY element containing "Porto" in dropdown
const dropdownPorto = await page.evaluate(() => {
  // The combobox uses cmdk under the hood - look for cmdk items
  const items = Array.from(document.querySelectorAll('[cmdk-item], [role="option"], [data-radix-popper-content-wrapper] *'))
    .filter(el => {
      const t = (el.textContent || '').trim()
      return t.toLowerCase().includes('porto') && t.length < 50
    })
  return items.slice(0, 5).map(el => ({ tag: el.tagName, role: el.getAttribute('role'), cmdk: el.getAttribute('cmdk-item'), text: el.textContent?.trim().substring(0, 50) }))
})
console.log('Porto-matching items:', JSON.stringify(dropdownPorto, null, 1).substring(0, 500))

// Try the cmdk approach: keyboard down then enter
await page.keyboard.press('ArrowDown')
await page.waitForTimeout(300)
await page.keyboard.press('Enter')
await page.waitForTimeout(800)

// Verify origin was set
const originValue = await origin.inputValue()
console.log('Origin value after selection:', originValue)

// Same for destination
console.log('\nFilling destination = Recife...')
const dest = page.locator('input[placeholder="Choose Destination"]')
await dest.click({ force: true, timeout: 8_000 })
await page.waitForTimeout(400)
await page.keyboard.press('Control+A')
await page.keyboard.press('Delete')
await page.keyboard.type('Recife', { delay: 110 })
await page.waitForTimeout(2_000)

await page.keyboard.press('ArrowDown')
await page.waitForTimeout(300)
await page.keyboard.press('Enter')
await page.waitForTimeout(800)
const destValue = await dest.inputValue()
console.log('Dest value after selection:', destValue)

// Screenshot before submit
await page.screenshot({ path: '/tmp/tap-before-submit.png', fullPage: false })

// Click Search
console.log('\nClicking Search...')
await page.click('button[type="submit"]:has-text("Search")', { force: true, timeout: 5_000 }).catch(e => console.log('search err:', e.message.substring(0,80)))
await page.waitForTimeout(20_000)

console.log(`\nFinal URL: ${page.url().substring(0, 120)}`)
console.log(`XHR responses captured: ${xhrs.length}`)
for (const x of xhrs.slice(0, 8)) {
  console.log(`  ${x.status} ${x.method} ${x.url.substring(0, 130)}`)
  console.log(`    ${x.bodyLen}b: ${x.snip.substring(0, 280)}`)
}

await browser.close()
