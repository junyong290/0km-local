const { chromium } = require('playwright-core')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const mode = process.argv[2] || 'after'
const root = path.resolve(__dirname, '../..')
const output = path.join(root, 'tests/evidence/v51/home')
const origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386'
fs.mkdirSync(output, { recursive: true })
async function checkIntroRecovery(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const source = '**/media/intro-flight.mp4*'
  await page.route(source, route => route.abort('failed'))
  await page.goto(origin + '/#/', { waitUntil: 'domcontentloaded' })
  await page.getByRole('link', { name: '여행 시작하기', exact: true }).waitFor()
  await page.waitForFunction(() => document.querySelector('.landing-film')?.error)
  const posterLoaded = await page.locator('.landing-poster').evaluate(img => img.complete && img.naturalWidth > 0)
  assert.ok(posterLoaded)
  assert.equal(await page.locator('.landing-film-controls,video[controls]').count(),0)
  await page.getByRole('link', {name: '공부 공간 둘러보기', exact: true}).click()
  await page.getByRole('heading', { name: '공간 아틀라스' }).waitFor()
  assert.equal(await page.locator('video').count(), 0)
  await page.close()
  return {posterLoaded, actualMediaRequestAborted: true, posterFallback: true, removedAfterExit: true}
}
async function run() {
  const b = await chromium.launch({ channel: 'chrome', headless: true })
  const report = {
    at: new Date().toISOString(),
    mode,
    chrome: b.version(),
    viewport: [],
    errors: [],
    mutations: [],
  }
  try {
    if (mode === 'recovery') {
      report.mediaRecovery = await checkIntroRecovery(b)
      fs.writeFileSync(path.join(output, 'recovery.json'), JSON.stringify(report, null, 2))
      return
    }
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
      [768, 1024],
    ]) {
      const context = await b.newContext({
        viewport: { width, height },
        deviceScaleFactor: 1,
        ...(width === 1440
          ? { recordVideo: { dir: output, size: { width: 1280, height: 800 } } }
          : {}),
      })
      const p = await context.newPage()
      p.on('pageerror', (e) => report.errors.push(String(e.message)))
      p.on('request', (r) => {
        if (r.url().includes('/api/') && r.method() !== 'GET')
          report.mutations.push(r.method() + ' ' + new URL(r.url()).pathname)
      })
      await p.goto(origin + '/#/', { waitUntil: 'domcontentloaded' })
      await p.locator('h1').first().waitFor()
      if (mode === 'after') {
        await p.getByRole('link', { name: '여행 시작하기', exact: true }).waitFor()
        await p.waitForFunction(() => document.querySelector('.landing-film')?.readyState >= 2)
      } else {
        await p.getByRole('heading', { name: '공간 아틀라스' }).waitFor()
      }
      await p.waitForTimeout(800)
      await p.screenshot({ path: path.join(output, mode + '-' + width + '.jpg'), quality: 88 })
      const layout = await p.evaluate(() => ({
        title: document.querySelector('h1').textContent.trim(),
        overflow: document.documentElement.scrollWidth > innerWidth,
        films: document.querySelectorAll('video').length,
        pageHeight: document.documentElement.scrollHeight,
      }))
      report.viewport.push({ width, height, ...layout })
      assert.equal(layout.overflow, false)
      if (mode === 'after' && width === 1440) {
        const film = p.locator('.landing-film')
        assert.equal(await film.evaluate(v=>v.muted&&!v.controls),true)
        await p.getByLabel('동작 줄이기').check()
        assert(await film.evaluate(v=>v.paused))
        await p.getByLabel('동작 줄이기').uncheck()
        await p.evaluate(()=>scrollTo(0,0))
      }
      await p.mouse.wheel(0, 650)
      await p.waitForTimeout(600)
      await p.screenshot({
        path: path.join(output, mode + '-spaces-' + width + '.jpg'),
        quality: 85,
      })
      if (mode === 'after' && width === 1440) {
        await p.getByRole('link', { name: '여행 시작하기', exact: true }).click()
        await p.waitForURL(/#\/flight/)
        assert.equal(await p.locator('.landing-film').count(), 0)
        await p.goBack()
        await p.getByRole('link', { name: '공부 공간 둘러보기', exact: true }).click()
        await p.getByRole('heading', { name: '공간 아틀라스' }).waitFor()
        assert.equal(await p.locator('.landing-film').count(), 0)
      }
      const video = p.video()
      await context.close()
      if (video) {
        await video.saveAs(path.join(output, mode + '-home.webm'))
        await video.delete()
      }
    }
    assert.deepEqual(report.errors, [])
    assert.deepEqual(report.mutations, [])
    fs.writeFileSync(path.join(output, mode + '.json'), JSON.stringify(report, null, 2))
  } catch (error) {
    report.errors.push(String(error))
    fs.writeFileSync(
      path.join(output, mode + '-failed-' + Date.now() + '.json'),
      JSON.stringify(report, null, 2),
    )
    throw error
  } finally {
    await b.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
