const { chromium } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const out = path.resolve(__dirname, '../evidence/client')
const report = {
  startedAt: new Date().toISOString(),
  checks: [],
  errors: [],
  actions: [],
  models: [],
}
;(async () => {
  const browser = await chromium.launch({
    channel: process.env.ZERO_BROWSER_CHANNEL || 'chrome',
    ...(process.env.ZERO_BROWSER_PATH ? { executablePath: process.env.ZERO_BROWSER_PATH } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    headless: true,
  })
  const page = await browser.newPage({
    viewport: { width: 1180, height: 780 },
    reducedMotion: 'reduce',
  })
  await page.addInitScript(() => {
    window.__media = []
    for (const event of ['loadedmetadata', 'loadeddata', 'playing'])
      document.addEventListener(
        event,
        (e) => {
          const v = e.target
          if (v instanceof HTMLVideoElement)
            window.__media.push({
              event,
              source: v.currentSrc.split('/').pop(),
              width: v.videoWidth,
              height: v.videoHeight,
              seconds: v.duration,
              time: Date.now(),
            })
        },
        true,
      )
  })
  page.setDefaultTimeout(50000)
  const origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386'
  page.on('pageerror', (e) => report.errors.push(e.message))
  page.on('response', (r) => {
    const u = new URL(r.url())
    if (u.pathname.endsWith('.glb')) report.models.push([u.pathname, r.status()])
    if (u.pathname.startsWith('/api/') && r.request().method() !== 'GET')
      report.actions.push([r.request().method(), u.pathname, r.status()])
  })
  const rest = async (endpoint) =>
    page.evaluate(async (url) => {
      const r = await fetch('/api/v1' + url)
      return await r.json()
    }, endpoint)
  try {
    await page.goto(origin + '/#/landmarks', { waitUntil: 'domcontentloaded' })
    const real = await rest('/landmarks')
    for (const slug of ['yeouido-hangang-park', 'eiffel-tower', 'louvre-museum']) {
      const record = real.find((r) => r.slug === slug)
      if (!record) throw Error('Missing ' + slug)
      await page.getByRole('button', { name: record.name, exact: true }).click()
      await page.getByRole('heading', { name: record.name, exact: true }).waitFor()
      const source = await page.getByRole('link', { name: '원천 자료' }).getAttribute('href')
      const linked = await rest('/landmarks/' + record.id + '/spaces')
      const first = linked[0]
      await page.getByRole('link', { name: first.name }).click()
      await page.getByRole('heading', { name: first.name, exact: true }).waitFor()
      await page.screenshot({ path: path.join(out, 'source-space-' + slug + '.png') })
      report.checks.push({
        check: 'raw to API to detail to space',
        slug,
        rawSha256: record.rawSha256,
        sourceRecordId: record.sourceRecordId,
        sourceId: record.sourceId,
        landmarkId: record.id,
        spaceId: first.id,
        roomId: first.roomId,
        href: source,
        spaceDetail: page.url(),
      })
      await page.goto(origin + '/#/landmarks')
    }
    await page.goto(origin + '/#/flight')
    await page.getByRole('button', { name: '기체·좌석 미리보기' }).click()
    await page.getByRole('button', { name: '18석 시제품 둘러보기' }).click()
    await page.getByRole('button', { name: '03F', exact: true }).click()
    if ((await page.locator('.plane-seats button').count()) !== 18)
      throw Error('18 seats mismatched')
    await page.waitForFunction(() => !document.querySelector('.model-frame small'))
    report.checks.push({ check: '18-seat cabin', lastPreview: '03F' })
    await page.getByRole('button', { name: '노선 목록' }).click()
    await page.getByRole('button', { name: '기체·좌석 미리보기' }).click()
    await page.getByRole('button', { name: '객실 단면 보기' }).click()
    await page.getByRole('button', { name: '12F', exact: true }).click()
    await page.waitForFunction(() => !document.querySelector('.model-frame small'))
    if ((await page.locator('.plane-seats button').count()) !== 72)
      throw Error('72 seats mismatched')
    await page.screenshot({ path: path.join(out, 'cabin-12F.png') })
    await page.getByRole('button', { name: '12F 좌석 확정' }).click()
    await page.locator('.tear-track').waitFor()
    await page.getByRole('button', { name: '한 번에 절취' }).click()
    await page.getByRole('button', { name: '절취 완료' }).waitFor()
    report.checks.push({ check: '72-seat cabin and alternate tear', seat: '12F' })
    const auth = await page.evaluate(
      async ({ email, pw }) => {
        const token = (await (await fetch('/api/v1/auth/csrf')).json()).token
        const r = await fetch('/api/v1/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': token },
          body: JSON.stringify({
            email,
            password: pw,
            nickname: '비행 검수' + Date.now().toString(36),
          }),
        })
        return r.status
      },
      {
        email: 'flight-' + Date.now() + '@example.invalid',
        pw: crypto.randomBytes(18).toString('hex'),
      },
    )
    if (auth !== 200) throw Error('test session ' + auth)
    await page.reload()
    await page.getByRole('button', { name: /ICN → CDG/ }).waitFor()
    await page.getByRole('button', { name: /ICN → CDG/ }).click()
    await page.getByRole('button', { name: '객실 단면 보기' }).click()
    await page.getByRole('button', { name: '01A', exact: true }).click()
    await page.getByRole('button', { name: '01A 좌석 확정' }).click()
    await page.locator('.tear-track').waitFor()
    const pathBox = await page.locator('.tear-track').boundingBox()
    const x = pathBox.x + 22,
      y = pathBox.y + 22,
      len = pathBox.height - 44
    await page.mouse.click(x, y + len)
    await page.getByText('0 / 32 구간').waitFor()
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + len * 0.48, { steps: 8 })
    await page.mouse.move(x + 40, y + len * 0.5)
    await page.mouse.up()
    await page.mouse.click(x, y + len)
    const partial = await page.locator('.ticket-layout .flight-panel p').last().innerText()
    const count = Number(partial.match(/^\d+/)[0])
    if (count < 1 || count >= 29) throw Error('out-of-path invalid progress ' + partial)
    await page.mouse.move(x, y + (len * count) / 32)
    await page.mouse.down()
    await page.mouse.move(x, y + (len * 29.03) / 32, { steps: 8 })
    await page.mouse.up()
    if ((await rest('/me/active-state')).journey) throw Error('29 segments started journey')
    await page.screenshot({ path: path.join(out, 'ticket-partial.png') })
    await page.mouse.move(x, y + (len * 29) / 32)
    await page.mouse.down()
    await page.mouse.move(x, y + len, { steps: 3 })
    await page.mouse.up()
    await page.locator('.air-player').waitFor({ timeout: 50000 })
    const active = await rest('/me/active-state')
    if (!active.journey?.id || active.focus?.state !== 'FOCUS')
      throw Error('Board atomic state missing')
    report.checks.push({
      check: 'tear guards and board',
      seat: active.journey.seatId,
      journeyId: active.journey.id,
      focusId: active.focus.id,
      durationMinutes: (active.journey.endsMs - active.journey.startedMs) / 60000,
      offPathCount: count,
      at29: 'no journey',
      phase: active.journey.phase,
    })
    const vid = page.locator('.air-player video')
    await vid.waitFor()
    await page.waitForFunction(
      () => window.__media?.some((e) => /^departure(?:-web)?\.mp4$/.test(e.source) && e.event === 'loadeddata'),
      null,
      { timeout: 30000 },
    )
    report.checks.push({
      check: 'departure video',
      ...(await page.evaluate(() =>
        window.__media.find((e) => /^departure(?:-web)?\.mp4$/.test(e.source) && e.event === 'loadeddata'),
      )),
    })
    await page.screenshot({ path: path.join(out, 'departure-video.png') })
    await page.waitForFunction(
      () => document.querySelector('.air-player video')?.dataset.assetId==='cruise',
      null,
      { timeout: 45000 },
    )
    report.checks.push({
      check: 'full-length cruise',
      ...(await vid.evaluate((v) => ({ source: v.currentSrc.split('/').pop(), loop: v.loop }))),
    })
    await page.getByRole('button', { name: '영상 설정', exact: true }).click()
    await page.getByRole('button', { name: '비행 취소', exact: true }).click()
    await page.getByRole('button', { name: '취소 확정' }).click()
    await page.getByRole('button', { name: '기체·좌석 미리보기' }).waitFor()
    const after = await rest('/me/active-state')
    report.checks.push({
      check: 'cancel preserves focus',
      focus: after.focus?.id === active.focus.id,
      journey: after.journey,
    })
  } catch (e) {
    report.failure = String(e)
    try {
      report.screenText = (await page.locator('body').innerText()).slice(-1400)
      await page.screenshot({ path: path.join(out, 'journey-failure.png') })
    } catch {}
    process.exitCode = 1
  } finally {
    report.finishedAt = new Date().toISOString()
    fs.writeFileSync(path.join(out, 'journey-browser.json'), JSON.stringify(report, null, 2))
    await browser.close()
    console.log(JSON.stringify(report))
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
