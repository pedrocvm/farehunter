import { chromium } from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'
chromium.use(StealthPlugin())

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] })
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  locale: 'pt-PT', timezoneId: 'Europe/Lisbon', viewport: { width: 1440, height: 900 },
})
const page = await ctx.newPage()
await page.goto('https://www.flytap.com/en-pt', { timeout: 40_000, waitUntil: 'domcontentloaded' })
await page.waitForTimeout(5_000)

// Dump every visible interactive element near top of page  
const interactive = await page.evaluate(`
  Array.from(document.querySelectorAll('input, button, [role="combobox"], [role="button"], [role="textbox"]'))
    .filter(el => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && r.top < 800 && r.top >= 0
    })
    .slice(0, 30)
    .map(el => ({
      tag: el.tagName,
      role: el.getAttribute('role'),
      type: el.getAttribute('type'),
      ph: el.getAttribute('placeholder'),
      name: el.getAttribute('name'),
      id: el.id,
      ariaLabel: el.getAttribute('aria-label'),
      ariaControls: el.getAttribute('aria-controls'),
      ariaExpanded: el.getAttribute('aria-expanded'),
      text: (el.textContent || '').trim().substring(0, 40),
      hidden: el.hidden,
      classNm: (el.className || '').toString().substring(0, 60),
    }))
`)
console.log(`Interactive elements found: ${interactive.length}`)
for (const e of interactive) {
  if (e.ph || e.ariaLabel || e.role || (e.text && e.text.length > 0 && e.text.length < 30)) {
    console.log(JSON.stringify(e))
  }
}

await browser.close()
