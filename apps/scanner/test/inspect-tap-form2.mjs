import { chromium } from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'
chromium.use(StealthPlugin())
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] })
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  locale: 'en-GB', timezoneId: 'Europe/Lisbon', viewport: { width: 1440, height: 900 },
})
const page = await ctx.newPage()
await page.goto('https://www.flytap.com/en-pt', { timeout: 40_000, waitUntil: 'domcontentloaded' })
await page.waitForTimeout(6_000)

const dump = await page.evaluate(() => {
  const all = Array.from(document.querySelectorAll('input, [role="combobox"], button[role="combobox"]'))
  return all.slice(0, 40).map(el => ({
    tag: el.tagName,
    role: el.getAttribute('role'),
    type: el.getAttribute('type'),
    ph: el.getAttribute('placeholder'),
    name: el.getAttribute('name'),
    id: el.id,
    ariaLabel: el.getAttribute('aria-label'),
    visible: (el.getBoundingClientRect().width > 0),
  }))
})
console.log(`Inputs/comboboxes total: ${dump.length}`)
for (const e of dump) {
  if (e.ph || e.ariaLabel || e.role === 'combobox' || e.name) console.log(JSON.stringify(e))
}

const searchBtns = await page.evaluate(() =>
  Array.from(document.querySelectorAll('button'))
    .filter(b => /search/i.test((b.textContent || '').trim()) || /search/i.test(b.getAttribute('aria-label') || ''))
    .slice(0, 5)
    .map(b => ({
      id: b.id,
      ariaLabel: b.getAttribute('aria-label'),
      text: (b.textContent || '').trim().substring(0, 40),
      type: b.getAttribute('type'),
    }))
)
console.log('Search buttons:', JSON.stringify(searchBtns))

await browser.close()
