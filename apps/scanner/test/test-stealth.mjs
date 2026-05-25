import { chromium } from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'

chromium.use(StealthPlugin())

const browser = await chromium.launch({ headless: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()

await page.goto('https://bot.sannysoft.com/', { timeout: 30_000, waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3_000)

const webdriverFlag = await page.evaluate('navigator.webdriver')
const ua = await page.evaluate('navigator.userAgent')
const plugins = await page.evaluate('navigator.plugins.length')
const langs = await page.evaluate('navigator.languages.join(",")')
const platform = await page.evaluate('navigator.platform')
const chromeRuntime = await page.evaluate('typeof window.chrome')

console.log(`navigator.webdriver: ${webdriverFlag}`)
console.log(`navigator.plugins.length: ${plugins}`)
console.log(`navigator.languages: ${langs}`)
console.log(`navigator.platform: ${platform}`)
console.log(`window.chrome: ${chromeRuntime}`)
console.log(`UA: ${ua}`)

await browser.close()
