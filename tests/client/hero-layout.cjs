// Run from the repository root with node tests/client/hero-layout.cjs [viewport width].
// Anonymous, read-only. Slow the cover requests so the pre-decode layout is observable.
const { chromium } = require('playwright-core')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const root = 'work/banners/'
const url = 'http://127.0.0.1:18388/#/'
const pages = ['explore', 'flight', 'community', 'journal', 'avatar-studio', 'mate']
const heightFor = { 1920: 1080, 1366: 768, 768: 1024, 390: 844, 320: 640 }
// Measured from the original Hangang cover at 100% zoom. Keep these
// independent of the CSS so a regression shared by every route is caught.
const hangang = {
  1920: [260, 112, 1400, 438],
  1366: [68.3, 112, 1229.4, 396.125],
  768: [24, 100, 720, 345],
  390: [16, 84, 358, 320],
  320: [16, 84, 288, 320]
}
fs.mkdirSync(root, { recursive: true })

function observeHero() {
  window.heroTrace = []
  let last
  function sample() {
    const hero = document.querySelector('.hero-page .hero')
    if (hero) {
      const rect = hero.getBoundingClientRect()
      const img = hero.querySelector('img')
      const route = location.hash
      if (last !== hero) {
        last = hero
        window.heroTrace.push({ route, boxes: [], waiting: 0, frames: 0 })
      }
      const entry = window.heroTrace.at(-1)
      entry.frames++
      if (!img.naturalWidth) entry.waiting++
      const box = [rect.x, rect.y + scrollY, rect.width, rect.height]
      if (entry.boxes.at(-1)?.join() !== box.join()) entry.boxes.push(box)
    }
    requestAnimationFrame(sample)
  }
  requestAnimationFrame(sample)
}

function measure(hero) {
  const box = el => {
    const r = el.getBoundingClientRect()
    return [r.left, r.top, r.width, r.height]
  }
  const point = sel => {
    const el = hero.querySelector(sel)
    return [...box(el).slice(0, 2), getComputedStyle(el).fontSize]
  }
  const img = hero.querySelector('img')
  const actions = hero.querySelector('.hero-actions')
  const rect = box(hero)
  const buttons = [...actions.children].map(box)
  return {
    rect, radius: getComputedStyle(hero).borderRadius,
    gap: box(hero.nextElementSibling)[1] - rect[1] - rect[3],
    title: point('h1'), label: point('.hero-location'), caption: point('p'),
    actions: box(actions), buttons, fit: getComputedStyle(img).objectFit,
    image: [img.naturalWidth, img.naturalHeight],
    dark: document.querySelector('.theme-switch').getAttribute('aria-checked'),
    overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
    zoom: visualViewport.scale, trace: window.heroTrace.at(-1)
  }
}

async function check(browser, width) {
  const viewport = { width, height: heightFor[width] || 844 }
  const mobile = width <= 660
  const p = await browser.newPage({ viewport, deviceScaleFactor: 1, isMobile: mobile,
    hasTouch: mobile, locale: 'ko-KR', colorScheme: 'light' })
  const failures = [], rows = []
  const verify = (ok, message) => { if (!ok) failures.push(message) }
  p.on('pageerror', e => failures.push(e.name + ' ' + e.message.slice(0, 100)))
  await p.addInitScript(observeHero)
  await p.route(/\/(art\/atlas\/|media\/departure|art\/hangang)/, async route => {
    await new Promise(resolve => setTimeout(resolve, 220))
    await route.continue()
  })
  await p.goto(url + 'explore')
  let reference
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') {
      await p.locator('.topbar .theme-switch').click()
      await p.waitForTimeout(800)
    }
    for (const page of pages) {
      const name = [width, theme, page].join('-')
      if (p.url() !== url + page) {
        const link = p.locator('.mainnav a[href$="#/' + page + '"]')
        if (!await link.isVisible()) await p.locator('.nav-toggle').click()
        await link.click()
        await p.waitForURL(url + page)
        await p.mouse.move(0, 0)
      }
      const hero = p.locator('.hero-page .hero')
      await p.waitForFunction(route => window.heroTrace.at(-1)?.route === '#/' + route, page)
      await hero.locator('img').evaluate(img => img.decode())
      await p.evaluate(() => document.fonts.ready)
      if (page === 'flight') await p.locator('.destination-board button').first().waitFor()
      await p.waitForTimeout(430)
      const row = await hero.evaluate(measure)
      rows.push({ page, theme, ...row })
      reference ??= row
      const matches = (a, b) => a.every((v, i) => v === b[i] || Math.abs(v - b[i]) < 0.1)
      if (hangang[width]) verify(matches(row.rect, hangang[width]), name + ' Hangang size')
      verify(row.radius === '24px' && row.gap === (mobile ? 30 : 43), name + ' Hangang spacing')
      for (const key of ['rect', 'title', 'label', 'caption']) {
        verify(matches(row[key], reference[key]), name + ' ' + key + ' ' + row[key])
      }
      for (const key of ['gap', 'radius']) verify(row[key] === reference[key], name + ' ' + key + ' ' + row[key])
      verify(row.dark === String(theme === 'dark'), name + ' theme')
      verify(row.trace.boxes.length === 1, name + ' shift ' + JSON.stringify(row.trace.boxes).slice(0, 90))
      verify(!row.overflow && row.zoom === 1, name + ' viewport ' + row.overflow + ' ' + row.zoom)
      verify(row.fit === 'cover' && row.image[0] > 0, name + ' image')
      for (const [x, y, w, h] of row.buttons) {
        verify(y === reference.actions[1] && h === 44 && x + w <= row.rect[0] + row.rect[2], name + ' button')
      }
      await hero.screenshot({ path: root + name + '.png' })
      console.log(name, row.rect.join(','), 'gap', row.gap, 'preload frames', row.trace.waiting)
    }
  }
  fs.writeFileSync(root + 'metrics-' + width + '.json',
    JSON.stringify({ chrome: browser.version(), viewport, rows, failures }, null, 2))
  await p.close()
  assert.deepEqual(failures, [])
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', timeout: 90000 })
  try {
    for (const w of process.argv[2] ? [Number(process.argv[2])] : [1920, 1366, 390]) await check(browser, w)
  } finally { await browser.close() }
}
run().catch(e => { console.error(e.message.slice(0, 900)); process.exitCode = 1 })
