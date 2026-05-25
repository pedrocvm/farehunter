import { chromium } from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'
chromium.use(StealthPlugin())
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] })
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  locale: 'en-GB', timezoneId: 'Europe/Lisbon', viewport: { width: 1600, height: 1100 },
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
await page.click('[aria-label="Open calendar"]', { force: true })
await page.waitForTimeout(2500)

// Dump the calendar dialog innerHTML
const cal = await page.evaluate(() => {
  const dlg = document.querySelector('[role="dialog"][data-state="open"]')
  if (!dlg) return { found: false }
  const r = dlg.getBoundingClientRect()
  return {
    found: true,
    r: { x: r.x, y: r.y, w: r.width, h: r.height },
    childTags: Array.from(dlg.children).map(c => c.tagName + '.' + (c.className || '').substring(0,30)),
    htmlSize: dlg.innerHTML.length,
    sample: dlg.innerHTML.substring(0, 2000).replace(/\s+/g, ' '),
  }
})
console.log('Cal dialog:', JSON.stringify(cal, null, 1).substring(0, 2500))

await browser.close()
