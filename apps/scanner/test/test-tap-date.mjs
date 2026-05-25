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
  ['onetrust-consent-sdk', 'onetrust-pc-sdk', 'ensBannerBG'].forEach(id => {
    const el = document.getElementById(id); if (el) el.remove()
  })
  document.querySelectorAll('.onetrust-pc-dark-filter, [data-nosnippet="true"]').forEach(el => el.remove())
})

// Look for date-related elements
const dateEls = await page.evaluate(() =>
  Array.from(document.querySelectorAll('button, input, [role="button"], [aria-label*="date" i], [aria-label*="depart" i], [aria-label*="return" i]'))
    .filter(el => {
      const r = el.getBoundingClientRect()
      if (r.width === 0) return false
      const txt = (el.textContent || '').toLowerCase()
      const aria = (el.getAttribute('aria-label') || '').toLowerCase()
      return /date|depart|return|calendar|when|\d{2}\/\d{2}/.test(txt + aria)
    })
    .slice(0, 12)
    .map(el => ({
      tag: el.tagName,
      role: el.getAttribute('role'),
      ariaLabel: el.getAttribute('aria-label'),
      placeholder: el.getAttribute('placeholder'),
      text: (el.textContent || '').trim().substring(0, 60),
      id: el.id || null,
    }))
)
console.log('Date-related elements:')
for (const e of dateEls) console.log('  ', JSON.stringify(e))

await browser.close()
