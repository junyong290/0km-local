const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright-core')

const origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386'
const output = path.resolve(__dirname, '../evidence/v51/home')
async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const report = {
    started: new Date().toISOString(),
    browser: browser.version(),
    checks: [],
    errors: [],
  }
  const mutations = []
  const observe = (req) => {
    if (req.url().includes('/api/') && req.method() !== 'GET')
      mutations.push(req.method() + ' ' + new URL(req.url()).pathname)
  }
  async function api(route, data) {
    let response
    if (data === undefined) response = await ctx.request.get(origin + '/api/v1' + route)
    else {
      const csrf = await (await ctx.request.get(origin + '/api/v1/auth/csrf')).json()
      response = await ctx.request.post(origin + '/api/v1' + route, {
        headers: { 'X-CSRF-TOKEN': csrf.token, 'Idempotency-Key': crypto.randomUUID() },
        data,
      })
    }
    assert.ok(response.ok(), route + ' HTTP ' + response.status())
    const body = await response.text()
    return body ? JSON.parse(body) : null
  }
  try {
    await api('/auth/signup', {
      email: 'home51-' + crypto.randomUUID() + '@example.invalid',
      password: crypto.randomBytes(18).toString('hex'),
      nickname: '홈' + Date.now().toString(36),
    })
    const focus = await api('/focus-sessions', { timezone: 'Asia/Seoul', targetMinutes: 25 })
    page.on('request', observe)
    await page.goto(origin + '/#/')
    await page.getByRole('link', { name: '집중 기록 이어가기' }).click()
    await page.waitForURL(/#\/journal/)
    const focusState = await api('/me/active-state')
    assert.equal(focusState.focus.id, focus.id)
    assert.equal(focusState.journey, null)
    assert.deepEqual(mutations, [])
    report.checks.push('홈에서 내 기록으로 이동한 뒤 같은 집중 세션 유지, 쓰기 요청 0건')
    page.off('request', observe)
    await api('/focus-sessions/' + focus.id + '/end', { expectedVersion: focusState.focus.version })

    await page.goto(origin + '/#/flight')
    await page.getByRole('button', { name: /ICN → CDG/ }).click()
    await page.getByRole('button', { name: '객실 단면 보기' }).click()
    await page.getByRole('button', { name: '02F', exact: true }).click()
    await page.getByRole('button', { name: '02F 좌석 확정' }).click()
    await page.getByRole('button', { name: '탑승권 절취 · 출발' }).click()
    await page.waitForFunction(() => !!document.querySelector('video')?.currentSrc)
    const inFlight = await api('/me/active-state')
    assert.ok(inFlight.journey?.id && inFlight.focus?.id)
    page.on('request', observe)
    await page.getByRole('link', { name: '0km 홈' }).click()
    const resume = page.getByRole('link', { name: '여행 이어가기' })
    await resume.waitFor()
    await page.waitForFunction(() => document.querySelector('.landing-film')?.currentTime > 0)
    assert.equal(await page.locator('video').count(), 1)
    await page.screenshot({ path: path.join(output, 'active-journey.jpg'), quality: 82 })
    await resume.click()
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll('video')).some((v) =>
        /departure|cruise/.test(v.currentSrc),
      ),
    )
    assert.equal(await page.locator('.landing-film').count(), 0)
    const resumed = await api('/me/active-state')
    assert.equal(resumed.journey.id, inFlight.journey.id)
    assert.equal(resumed.focus.id, inFlight.focus.id)
    assert.deepEqual(mutations, [])
    report.checks.push('여행 중 홈 왕복, 같은 여행·집중 ID 복구, 홈 영상 해제, 쓰기 요청 0건')
  } catch (err) {
    report.errors.push(String(err))
    throw err
  } finally {
    page.off('request', observe)
    try {
      const state = await api('/me/active-state')
      if (state?.journey)
        await api('/journeys/' + state.journey.id + '/cancel', {
          expectedVersion: state.journey.version,
        })
      const latest = await api('/me/active-state')
      if (latest?.focus)
        await api('/focus-sessions/' + latest.focus.id + '/end', {
          expectedVersion: latest.focus.version,
        })
    } finally {
      fs.writeFileSync(path.join(output, 'resume.json'), JSON.stringify(report, null, 2))
      await browser.close()
    }
  }
}
run().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
