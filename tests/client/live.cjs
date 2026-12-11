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
    viewport: { width: 1120, height: 720 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(25000)
  const base = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386'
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
      return { status: r.status, data: await r.json() }
    }, endpoint)
  try {
    await page.goto(base, { waitUntil: 'domcontentloaded' })
    await page.getByRole('link', { name: '로그인', exact: true }).click()
    await page.getByRole('button', { name: '새 계정 만들기' }).click()
    const suffix = Date.now().toString(36)
    await page.getByLabel('닉네임').fill('화면검수' + suffix)
    await page.getByLabel('이메일').fill('browser-' + suffix + '@example.invalid')
    await page.getByLabel('비밀번호').fill(crypto.randomBytes(18).toString('hex'))
    await page.getByRole('button', { name: '가입하기' }).click()
    await page.waitForURL(base + '/#/')
    const me = await rest('/me')
    if (me.status !== 200) throw Error('Signup session missing')
    report.checks.push({ check: 'signup session', status: me.status })
    await page.getByRole('link', { name: '랜드마크 지도' }).click()
    await page.locator('.source-grid .post-row').first().waitFor()
    const landmarks = (await rest('/landmarks')).data,
      spaces = (await rest('/spaces')).data
    for (const record of landmarks.slice(0, 3)) {
      await page.getByRole('button', { name: record.name, exact: true }).click()
      await page.getByRole('heading', { name: record.name, exact: true }).waitFor()
      const link = page.getByRole('link', { name: '원천 자료' })
      const href = await link.getAttribute('href')
      report.checks.push({
        check: 'landmark API to screen',
        landmarkId: record.id,
        sourceRecordId: record.sourceRecordId,
        sourceId: record.sourceId,
        name: record.name,
        href,
      })
    }
    await page.screenshot({ path: path.join(out, 'landmark-provenance.png') })
    await page.goto(base + '/#/community')
    await page.getByRole('button', { name: '글쓰기', exact: true }).click()
    await page.getByLabel('제목').fill('브라우저 검수 ' + suffix)
    await page.getByLabel('내용').fill('격리 검수 계정의 게시판 저장 확인')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await page.getByLabel('댓글', { exact: true }).fill('댓글 작성 및 조회 확인')
    await page.getByRole('button', { name: '댓글 등록' }).click()
    await page.getByText('댓글 작성 및 조회 확인', { exact: true }).waitFor()
    report.checks.push({ check: 'post and comment via UI' })
    await page.goto(base + '/#/journal')
    await page.getByLabel('새 계획 이름').fill('브라우저 검수 계획 ' + suffix)
    await page.getByRole('button', { name: '추가', exact: true }).first().click()
    await page.getByLabel('새 할 일').fill('집중 준비')
    await page.locator('.plan form button').click()
    await page.getByLabel('집중 준비').check()
    report.checks.push({ check: 'plan and task via UI', plans: (await rest('/me/plans')).data })
    const s =
      spaces.find((s) => s.slug === 'hangang-sunset' && s.ready) ?? spaces.find((s) => s.ready)
    if (!s) {
      report.checks.push({
        check: 'live room',
        status: 'BLOCKED',
        reason: 'no verified ready spaces',
      })
      return
    }
    await page.goto(base + '/#/spaces/' + s.slug)
    await page.getByRole('button', { name: '공간 입장', exact: true }).click()
    await page.getByText('공동 공부 공간', { exact: true }).waitFor({ timeout: 65000 })
    await page.waitForFunction(() => !document.querySelector('.room-loading'), null, {
      timeout: 60000,
    })
    const before = await rest('/me/active-state')
    report.checks.push({
      check: 'join',
      membershipId: before.data.membership.id,
      focus: before.data.focus,
    })
    await page.getByRole('button', { name: '좌석 목록' }).click()
    await page.getByRole('button', { name: 'seat_001 좌석' }).click()
    await page.getByRole('button', { name: '일어나기', exact: true }).waitFor({ timeout: 95000 })
    const seated = await rest('/me/active-state')
    report.checks.push({
      check: 'actual seat claim',
      seatId: seated.data.membership.seatId,
      focus: seated.data.focus,
    })
    await page.screenshot({ path: path.join(out, 'live-hangang-study.png') })
    await page.getByRole('button', { name: '집중 시작' }).click()
    await page.getByRole('button', { name: '일시정지' }).click()
    await page.getByRole('button', { name: '재개' }).waitFor()
    const paused = await rest('/me/active-state')
    await page.getByRole('button', { name: '일어나기', exact: true }).click()
    await page.getByRole('button', { name: '공간 나가기' }).click()
    await page.waitForURL('**/#/spaces/**')
    const left = await rest('/me/active-state')
    report.checks.push({
      check: 'focus persists through stand and leave',
      sameFocus: paused.data.focus.id === left.data.focus.id,
      state: left.data.focus.state,
      membership: left.data.membership,
    })
  } catch (e) {
    report.failure = String(e)
    try {
      report.screenText = (await page.locator('body').innerText()).slice(-1400)
      await page.screenshot({ path: path.join(out, 'live-failure.png') })
    } catch {}
    process.exitCode = 1
  } finally {
    report.finishedAt = new Date().toISOString()
    fs.writeFileSync(path.join(out, 'live-browser.json'), JSON.stringify(report, null, 2))
    await browser.close()
    console.log(JSON.stringify(report))
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
