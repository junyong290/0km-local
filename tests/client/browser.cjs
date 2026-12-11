const { chromium } = require('playwright-core')
const fs = require('node:fs')
const path = require('node:path')
const output = path.resolve(__dirname, '../evidence/client')
const report = {
  startedAt: new Date().toISOString(),
  origin: process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386',
  checks: [],
  errors: [],
  resources: [],
}
;(async () => {
  const browser = await chromium.launch({
    channel: process.env.ZERO_BROWSER_CHANNEL || 'chrome',
    ...(process.env.ZERO_BROWSER_PATH ? { executablePath: process.env.ZERO_BROWSER_PATH } : {}),
    headless: true,
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-dev-shm-usage',
      '--no-first-run',
    ],
  })
  report.browser = browser.version()
  const page = await browser.newPage({
    viewport: { width: 1440, height: 980 },
    deviceScaleFactor: 1,
  })
  page.on('pageerror', (e) => report.errors.push(e.message))
  page.on('response', (r) => {
    if (r.url().includes('/models/') && r.url().endsWith('.glb'))
      report.resources.push({ url: r.url().split('/').pop(), status: r.status() })
  })
  try {
    await page.goto(report.origin + '/#/explore', { waitUntil: 'domcontentloaded', timeout: 120000 })
    await page.getByText('공간 아틀라스', { exact: true }).first().waitFor({ timeout: 90000 })
    for (const [width, height] of [
      [1440, 980],
      [768, 1024],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height })
      await page.waitForFunction(() =>
        Array.from(document.querySelectorAll('.hero-img,.cardimage img')).every((i) => i.complete),
      )
      await page.screenshot({
        path: path.join(output, 'explore-' + width + '.png'),
        fullPage: true,
        timeout: 90000,
      })
      report.checks.push({
        check: 'explore-layout',
        width,
        height,
        horizontalOverflow: await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        cards: await page.locator('.space-card').count(),
      })
    }
    await page.getByRole('button', { name: '파리', exact: true }).click()
    report.checks.push({ check: 'paris-filter', cards: await page.locator('.space-card').count() })
    await page.getByRole('button', { name: '공간 검색', exact: true }).click()
    await page.getByRole('textbox', { name: '공간 검색어' }).fill('루브르')
    report.checks.push({
      check: 'landmark-filter',
      cards: await page.locator('.space-card').count(),
      name: await page.locator('.space-card h3').innerText(),
    })
    await page.setViewportSize({ width: 1152, height: 750 })
    await page.goto(report.origin + '/#/spaces/hangang-sunset')
    await page.getByRole('link', { name: '3D 미리보기' }).click()
    await page.waitForSelector('.viewport canvas', { timeout: 90000 })
    await page.waitForFunction(() => !document.querySelector('.room-loading'), { timeout: 90000 })
    await page.screenshot({ path: path.join(output, 'hangang-entry.png'), timeout: 90000 })
    await page.getByRole('button', { name: '좌석 목록' }).click()
    const seats = await page.locator('.seat-grid button').count()
    await page.getByRole('button', { name: 'seat_001 좌석' }).click()
    await page.getByText('좌석 01 시점', { exact: true }).waitFor()
    await page.waitForTimeout(600)
    await page.screenshot({ path: path.join(output, 'hangang-seat-001.png'), timeout: 90000 })
    report.checks.push({ check: 'asset-preview', seats, mode: 'no membership', seat: 'seat_001' })
    await page.getByRole('button', { name: '시점 나가기' }).click()
    await page.getByRole('button', { name: '공간 나가기' }).click()
    report.checks.push({ check: 'preview-exit', url: page.url() })
  } catch (e) {
    report.failure = String(e)
    process.exitCode = 1
  } finally {
    report.finishedAt = new Date().toISOString()
    fs.writeFileSync(path.join(output, 'browser-checks.json'), JSON.stringify(report, null, 2))
    await browser.close()
    console.log(JSON.stringify(report))
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
