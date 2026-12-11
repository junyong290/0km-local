const { chromium } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path')
const mode = process.argv[2] || 'after'
const out = path.resolve(__dirname, '../evidence/v52/screens', mode)
fs.mkdirSync(out, { recursive: true })
;(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  })
  const page = await browser.newPage({
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  })
  const results = [],
    origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386'
  try {
    if (!process.argv.includes('--rooms-only'))
      for (const width of [1440, 768, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
        await page.goto(origin + '/#/')
        await page.locator('h1').first().waitFor()
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(500)
        results.push(
          await page.evaluate(() => ({
            width: innerWidth,
            overflow: document.documentElement.scrollWidth > innerWidth,
            fonts: [...document.fonts].map((f) => [f.family, f.status]),
            elements: ['h1', '.landing-copy p', '.landing-primary'].map((s) => {
              const n = document.querySelector(s),
                c = getComputedStyle(n)
              return {
                s,
                family: c.fontFamily,
                weight: c.fontWeight,
                size: c.fontSize,
                lineHeight: c.lineHeight,
                rect: n.getBoundingClientRect().toJSON(),
              }
            }),
          })),
        )
        await page.screenshot({
          path: path.join(out, 'home-' + width + '.jpg'),
          type: 'jpeg',
          quality: 88,
        })
      }
    await page.setViewportSize({ width: 1440, height: 900 })
    if (!process.argv.includes('--home-only'))
      for (const slug of [
        'hangang-sunset',
        'gwangalli-ocean',
        'eiffel-atelier',
        'louvre-secret-study',
      ]) {
        try {
          await page.goto('about:blank', { waitUntil: 'commit' })
          await page.goto(origin + '/#/rooms/' + slug + '?preview=1', {
            waitUntil: 'domcontentloaded',
            timeout: 100000,
          })
          await page.locator('.viewport canvas').waitFor({ timeout: 100000 })
          await page.waitForFunction(() => !document.querySelector('.room-loading'), null, {
            timeout: 120000,
          })
          await page.waitForTimeout(1300)
          await page.screenshot({ path: path.join(out, slug + '.jpg'), type: 'jpeg', quality: 88 })
        } catch (e) {
          results.push({ slug, error: e.message })
        }
      }
  } finally {
    fs.writeFileSync(
      path.join(out, process.argv.includes('--rooms-only') ? 'rooms-browser.json' : 'browser.json'),
      JSON.stringify(results, null, 2),
    )
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
