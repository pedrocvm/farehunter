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
await page.waitForTimeout(4_000)
await page.evaluate(() => {
  ['onetrust-consent-sdk', 'onetrust-pc-sdk'].forEach(id => { const el = document.getElementById(id); if (el) el.remove() })
  document.querySelectorAll('.onetrust-pc-dark-filter, [data-nosnippet="true"]').forEach(el => el.remove())
})

// One-way + fill fields
await page.click('#tripType-option-1', { force: true }).catch(()=>{})
await page.waitForTimeout(500)

// Click "Select Dates" / Open calendar
const dateBtn = page.locator('[aria-label="Open calendar"]').first()
console.log('Calendar btn count:', await dateBtn.count())
await dateBtn.click({ force: true })
await page.waitForTimeout(2000)

// Dump entire document structure looking for "calendar" or "day" elements
const calData = await page.evaluate(() => {
  // Look for radix dialog, date-picker, calendar grid
  const popovers = Array.from(document.querySelectorAll('[data-radix-popper-content-wrapper], [role="dialog"], [class*="calendar" i], [class*="datepicker" i], [data-state="open"]'))
  return popovers.slice(0, 10).map(p => {
    const r = p.getBoundingClientRect()
    return {
      tag: p.tagName,
      cls: (p.className || '').toString().substring(0, 80),
      role: p.getAttribute('role'),
      dataState: p.getAttribute('data-state'),
      visible: r.width > 0 && r.height > 0,
      width: r.width,
      childCount: p.children.length,
      sampleHtml: p.innerHTML.substring(0, 300).replace(/\s+/g, ' '),
    }
  })
})
console.log('Popovers found:', JSON.stringify(calData, null, 1).substring(0, 1800))

await browser.close()
