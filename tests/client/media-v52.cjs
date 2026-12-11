// Exercise the shipping player and original video files with an isolated journey clock.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const original = process.argv.includes('--original')
const stallRecovery = process.argv.includes('--stall-recovery')
const out = process.env.ZERO_MEDIA_EVIDENCE || path.resolve(__dirname, '../evidence/v52/media', original ? 'original' : '.'),
  origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386'
fs.mkdirSync(out, { recursive: true })
;(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required'],
  })
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  const page = await ctx.newPage()
  const report = {
    origin,
    fixture:
      'Isolated browser mount of shipping FlightPlayer; synthetic server clock, no DB writes',
    errors: [],
    cycles: [],
    checks: [],
    began: new Date().toISOString(),
  }
  page.on('pageerror', (e) => report.errors.push(e.message))
  const sourceRequests = []
  let heldInitialRequest = false
  let releaseRequest = () => {}
  page.on('response', (r) => {
    if (/\/audio\/|\/media\/[^/]+\.mp4/.test(r.url()))
      sourceRequests.push([r.url().split('/').pop(), r.status()])
  })
  try {
    if (stallRecovery) {
      const release = new Promise((resolve) => {
        releaseRequest = resolve
      })
      await page.route('**/media/departure-web.mp4', async (request) => {
        if (heldInitialRequest) return request.continue()
        heldInitialRequest = true
        await release
        await request.abort('aborted').catch(() => {})
      })
    }
    const main = await (await ctx.request.get(origin + '/src/main.ts')).text()
    const vue = main.match(/from\s*["']([^"']*\/vue\.js[^"']*)/)[1]
    const pinia = main.match(/from\s*["']([^"']*\/pinia\.js[^"']*)/)?.[1]
    await page.route('**/__v52_media_qa', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0"><main id="qa"></main></body></html>',
      }),
    )
    await page.goto(origin + '/__v52_media_qa')
    await page.evaluate(
      async ({ vue, pinia, original }) => {
        const { createApp, reactive, h } = await import(vue),
          { default: Player } = await import('/src/FlightPlayer.vue')
        await import('/src/studio.css')
        if (original)
          sessionStorage.setItem(
            'zerokm-v51-flight-evidence-only',
            JSON.stringify({
              phase: 'DEPARTURE',
              asset: 'departure',
              time: 0,
              quality: 'original',
            }),
          )
        const now = Date.now()
        window.trip = reactive({
          id: 'evidence-only',
          phase: 'DEPARTURE',
          state: 'ACTIVE',
          seatId: '06A',
          startedMs: now,
          endsMs: now + 13 * 3600000,
          serverNow: new Date(now).toISOString(),
          destinationId: 'fixture',
        })
        const airports = {
          originAirportInfo: {
            iata: 'ICN',
            latitude: 37.4602,
            longitude: 126.4407,
            elevationFt: 23,
          },
          arrivalAirportInfo: {
            iata: 'LAX',
            latitude: 33.9425,
            longitude: -118.4081,
            elevationFt: 125,
          },
        }
        window.events = []
        window.arrivalVisualComplete = 0
        document.addEventListener(
          'ended',
          (e) => {
            if (e.target instanceof HTMLVideoElement)
              window.events.push({
                id: e.target.dataset.assetId,
                t: e.target.currentTime,
                duration: e.target.duration,
                rate: e.target.playbackRate,
                width: e.target.videoWidth,
                height: e.target.videoHeight,
                source: new URL(e.target.currentSrc).pathname,
                at: performance.now(),
                frames: e.target.getVideoPlaybackQuality().totalVideoFrames,
                drops: e.target.getVideoPlaybackQuality().droppedVideoFrames,
              })
          },
          true,
        )
        const app = createApp({
          render: () =>
            h(Player, {
              trip: window.trip,
              route: airports,
              focus: { id: 'test-focus', state: 'FOCUS', targetMinutes: 25, focusedSeconds: 0 },
              focusReceived: now,
              origin: 'ICN',
              arrival: 'LAX',
              city: '로스앤젤레스',
              flightNumber: 'QA',
              recover: original,
              cancelPending: false,
              onLandingFinished: () => window.arrivalVisualComplete++,
            }),
        })
        if (pinia) {
          const { createPinia } = await import(pinia)
          app.use(createPinia())
        }
        app.mount('#qa')
        window.fixtureApp = app
      },
      { vue, pinia, original },
    )
    const vid = page.locator('video').first()
    await vid.waitFor({ timeout: 50000 })
    if (stallRecovery) {
      const retry = page.getByRole('button', { name: '버퍼링 중 · 다시 불러오기' })
      await retry.waitFor({ timeout: 45000 })
      const state = () =>
        vid.evaluate((v) => ({
          media: v.currentTime,
          cue: Number(v.dataset.mediaTime),
          routeProgress: Number(document.querySelector('.route-chart g[data-x]').dataset.progress),
          readyState: v.readyState,
        }))
      const before = await state()
      await page.waitForTimeout(850)
      const after = await state()
      assert.ok(heldInitialRequest && after.readyState < 2)
      assert.equal(after.media, before.media)
      assert.equal(after.cue, before.cue)
      assert.ok(after.routeProgress > before.routeProgress)
      await retry.click()
      releaseRequest()
      await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0.3)
      report.checks.push({ startupRequestDelayed: true, before, after, recovered: await state() })
      report.pass = true
      return
    }
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0.25)
    const record = async (label) => ({
      label,
      ...(await vid.evaluate((v) => ({
        id: v.dataset.assetId,
        source: new URL(v.currentSrc).pathname,
        width: v.videoWidth,
        height: v.videoHeight,
        t: v.currentTime,
        duration: v.duration,
        phase: v.dataset.visualPhase,
        speedText: document.querySelector('.air-data')?.innerText,
      }))),
    })
    report.checks.push(await record('departure'))
    await page.screenshot({
      path: path.join(out, 'player-departure.jpg'),
      type: 'jpeg',
      quality: 84,
    })
    await page.evaluate(() => {
      window.trip.phase = 'CRUISE'
    })
    await page.getByRole('button', { name: '개인 환경음', exact: true }).click()
    await page.getByRole('button', { name: '공간 추천', exact: true }).click()
    const enable=page.getByRole('button',{name:'소리 켜기',exact:true})
    if(await enable.count())await enable.first().click()
    await page.getByRole('button',{name:'전체 음소거',exact:true}).waitFor()
    await page.getByLabel('비', { exact: true }).check()
    await page.getByRole('button', { name: '프리셋 저장', exact: true }).click()
    await page.getByRole('button', { name: '개인 환경음', exact: true }).click()
    await page.waitForFunction(() => window.events.length >= 1, null, { timeout: 120000 })
    await page.waitForFunction(
      () => document.querySelector('video')?.dataset.visualPhase === '순항',
    )
    await page.waitForFunction(() => {
      const v = document.querySelector('video')
      return v && !v.paused && v.currentTime > 0.2
    })
    report.checks.push(await record('cruise'))
    await page.getByRole('button', { name: '영상 일시정지' }).click()
    const start = await vid.getAttribute('data-media-time')
    await page.waitForTimeout(650)
    const end = await vid.getAttribute('data-media-time')
    assert.ok(Math.abs(Number(end) - Number(start)) < 0.15, 'media cues freeze on pause')
    await page.getByRole('button', { name: '영상 재생' }).click()
    const position = () =>
      page
        .locator('.route-chart g[data-x]')
        .evaluate((g) => [Number(g.dataset.x), Number(g.dataset.y)])
    const startPosition = await position()
    await page.evaluate(() => {
      const trip = window.trip
      trip.serverNow = new Date(
        trip.startedMs + (trip.endsMs - trip.startedMs) * 0.42,
      ).toISOString()
    })
    await page.waitForFunction(([x, y]) => {
      const dot = document.querySelector('.route-chart g[data-x]')
      return Math.hypot(Number(dot.dataset.x) - x, Number(dot.dataset.y) - y) > 5
    }, startPosition)
    const mini = await position()
    await page.evaluate(() => {
      window.trip.serverNow = new Date(Date.parse(window.trip.serverNow) - 60000).toISOString()
    })
    await page.waitForTimeout(300)
    const corrected = await position()
    assert.ok(Math.hypot(corrected[0] - mini[0], corrected[1] - mini[1]) < 0.08)
    report.checks.push({
      controlledClockMap: {
        startPosition,
        at42Percent: mini,
        afterNegative60SecondCorrection: corrected,
      },
    })
    await page.getByRole('button', { name: '지도 확대', exact: true }).click()
    const expanded = await position()
    assert.ok(Math.hypot(expanded[0] - mini[0], expanded[1] - mini[1]) < 0.08)
    report.checks.push({ mini, expanded })
    await page.getByRole('button', { name: '지도 더 확대', exact: true }).click()
    const zoomed = await page.locator('.route-chart svg').getAttribute('viewBox')
    await page.getByRole('button', { name: '전체 항로', exact: true }).click()
    assert.notEqual(zoomed, await page.locator('.route-chart svg').getAttribute('viewBox'))
    await page.getByRole('button', { name: '축소', exact: true }).click()
    await page.screenshot({ path: path.join(out, 'player-cruise.jpg'), type: 'jpeg', quality: 85 })
    await page.getByRole('button', { name: '전체화면', exact: true }).click()
    await page.waitForFunction(() => {
      const panel = document.querySelector('.air-player')
      return document.fullscreenElement === panel || panel.classList.contains('air-immersive')
    })
    await page.getByRole('button', { name: '개인 환경음', exact: true }).click()
    const framing = await page.locator('.air-player').evaluate((panel) => ({
      native: document.fullscreenElement === panel,
      immersive: panel.classList.contains('air-immersive'),
      video: !!panel.querySelector('video'),
      map: !!panel.querySelector('.route-chart'),
      mixer: Array.from(panel.querySelectorAll('.sound-mix button')).some(
        (b) => b.getClientRects().length > 0,
      ),
    }))
    assert.ok(framing.video && framing.map && framing.mixer)
    report.checks.push({ fullscreen: framing })
    await page.screenshot({ path: path.join(out, 'flight-mixer.jpg'), type: 'jpeg', quality: 85 })
    await page.getByRole('button', { name: '개인 환경음', exact: true }).click()
    await page.getByRole('button', { name: '조작 숨기기' }).click()
    assert.equal(await page.locator('.air-atlas').count(), 0)
    await page.getByRole('button', { name: '조작 보이기' }).click()
    await page
      .getByRole('button', {
        name: framing.native ? '전체화면 종료' : '몰입 모드 종료',
        exact: true,
      })
      .click()
    await page.waitForFunction(
      () => !document.fullscreenElement && !document.querySelector('.air-immersive'),
    )
    await page.waitForFunction(() => window.events.length >= 3, null, { timeout: 240000 })
    await page.waitForFunction(
      () =>
        document.querySelector('video').currentTime > 2 &&
        document.querySelector('video').currentTime < 20,
      null,
      { timeout: 30000 },
    )
    await page.evaluate(() => {
      window.trip.phase = 'ARRIVED'
      window.trip.serverNow = new Date(window.trip.endsMs + 500).toISOString()
      window.trip.state = 'ARRIVED'
    })
    await page.getByText('도착 완료 · 연출 마무리 중', { exact: false }).first().waitFor()
    report.checks.push(await record('arrival while cruise still playing'))
    await page.waitForFunction(() => window.arrivalVisualComplete > 0, null, { timeout: 150000 })
    report.cycles = await page.evaluate(() => window.events)
    assert.equal(report.cycles.length, 5)
    for (const c of report.cycles) {
      assert.ok(Math.abs(c.t - c.duration) < 0.1)
      assert.equal(c.rate, 1)
      if (original) assert.ok(c.width >= 3840, 'Native dimensions ' + c.width)
    }
    report.checks.push(await record('landing complete'))
    report.pass = true
  } catch (e) {
    report.errors.push(e.stack)
    process.exitCode = 1
  } finally {
    releaseRequest()
    if (!report.cycles.length)
      report.cycles = await page.evaluate(() => window.events || []).catch(() => [])
    report.quality = original ? 'original' : '720p'
    report.requests = sourceRequests
    report.finished = new Date().toISOString()
    fs.writeFileSync(
      path.join(out, stallRecovery ? 'stall-recovery.json' : 'playback.json'),
      JSON.stringify(report, null, 2),
    )
    console.log(report.pass || report.errors)
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
