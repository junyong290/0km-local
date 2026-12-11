const { chromium } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path')
const out = path.resolve(__dirname, '../evidence/client'),
  origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386'
;(async () => {
  const browser = await chromium.launch({
    channel: process.env.ZERO_BROWSER_CHANNEL || 'chrome',
    ...(process.env.ZERO_BROWSER_PATH ? { executablePath: process.env.ZERO_BROWSER_PATH } : {}),
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  })
  const report = {
    checks: [],
    errors: [],
    context:
      'Blender scene previews without room membership. Chromium device emulation, no physical mobile device.',
  }
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    })
    page.on('pageerror', (e) => report.errors.push(e.message))
    for (const slug of [
      'hangang-sunset',
      'gwangalli-ocean',
      'eiffel-atelier',
      'louvre-secret-study',
    ]) {
      await page.goto(origin + '/#/spaces/' + slug)
      await page.locator('.detail-art img').waitFor()
      await page.waitForFunction(() => document.querySelector('.detail-art img').complete)
      await page.screenshot({ path: path.join(out, slug + '-detail-1440.png') })
      await page.getByRole('link', { name: '3D 미리보기' }).click()
      await page.waitForSelector('.viewport canvas', { timeout: 90000 })
      await page.waitForFunction(() => !document.querySelector('.room-loading'), null, {
        timeout: 90000,
      })
      await page.waitForTimeout(600)
      await page.screenshot({ path: path.join(out, slug + '-entry-1440.png') })
      if (slug === 'hangang-sunset')
        await page.screenshot({ path: path.join(out, 'hangang-entry.png') })
      await page.getByRole('button', { name: '좌석 목록' }).click()
      const seats = await page.locator('.seat-grid button').count()
      await page.getByRole('button', { name: 'seat_001 좌석' }).click()
      await page.getByText('좌석 01 시점', { exact: true }).waitFor()
      await page.waitForTimeout(700)
      await page.screenshot({ path: path.join(out, slug + '-study-1440.png') })
      if (slug === 'hangang-sunset')
        await page.screenshot({ path: path.join(out, 'hangang-seat-001.png') })
      report.checks.push({ slug, seats, width: 1440, height: 900, seat: 'seat_001' })
    }
    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    })
    await mobile.goto(origin + '/#/rooms/louvre-secret-study?preview=1')
    await mobile.waitForSelector('.viewport canvas', { timeout: 90000 })
    await mobile.waitForFunction(() => !document.querySelector('.room-loading'), null, {
      timeout: 90000,
    })
    await mobile.getByRole('button', { name: '좌석 목록' }).tap()
    await mobile.getByRole('button', { name: 'seat_030 좌석' }).tap()
    await mobile.getByText('좌석 30 시점', { exact: true }).waitFor()
    await mobile.screenshot({ path: path.join(out, 'louvre-study-touch-390.png') })
    report.checks.push({
      slug: 'louvre-secret-study',
      width: 390,
      height: 844,
      device: 'Chrome emulation',
      seat: 'seat_030',
      input: 'touch',
    })
  } catch (e) {
    report.failure = String(e)
    process.exitCode = 1
  } finally {
    report.finishedAt = new Date().toISOString()
    fs.writeFileSync(path.join(out, 'space-previews.json'), JSON.stringify(report, null, 2))
    await browser.close()
    console.log(JSON.stringify(report))
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
