// Time-boundary QA on the isolated local development DB. Only the account this
// process just created can match the UPDATE. Flight duration remains unchanged.
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '../..')
const runtime = process.env.ZKM_V5_RUNTIME || path.join(root, 'server/.runtime')
const origin = 'http://127.0.0.1:18386'
const out = path.join(root, 'tests/evidence/client')
const email = 'arrival-' + crypto.randomUUID() + '@example.invalid'

function shiftJourney(trip, owner, remainingMs) {
  for (const id of [trip.id, owner]) assert.match(id, /^[a-f0-9-]{36}$/)
  const duration = trip.endsMs - trip.startedMs
  assert.equal(duration, 51900000)
  const mysql = path.join(process.env.ZKM_V5_MYSQL_HOME, 'bin/mysql.exe')
  const env = { ...process.env, MYSQL_PWD: fs.readFileSync(path.join(runtime, 'app.pass'), 'utf8').trim() }
  const sql = `SET @arrival=ROUND(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000)+${remainingMs};
    UPDATE journey j JOIN member m ON m.id=j.user_id
    SET j.start_ms=@arrival-${duration}, j.end_ms=@arrival
    WHERE j.id='${trip.id}' AND m.id='${owner}' AND m.email='${email}' AND j.state='ACTIVE';
    SELECT ROW_COUNT();`
  const count = execFileSync(mysql, ['--no-defaults', '--host=127.0.0.1', '--port=13385',
    '--user=zkm_v5_app', '--protocol=TCP', '--batch', '--skip-column-names',
    'zkm_v5_studio', '--execute', sql], { env, encoding: 'utf8' }).trim()
  assert.equal(count, '1')
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const context = await browser.newContext({ viewport: { width: 1100, height: 720 } })
  const page = await context.newPage()
  page.setDefaultTimeout(35000)
  const report = { startedAt: new Date().toISOString(), fixture: 'Only a newly created QA account’s start_ms/end_ms shifted together. Route duration untouched.', stages: [] }
  try {
    let token
    async function request(method, endpoint, data) {
      const res = await context.request.fetch(origin + '/api/v1' + endpoint, {
        method, data, headers: token ? { 'X-CSRF-TOKEN': token, 'Idempotency-Key': crypto.randomUUID() } : {},
      })
      assert.ok(res.ok(), endpoint + ' HTTP ' + res.status())
      return res.json()
    }
    token = (await request('GET', '/auth/csrf')).token
    const member = await request('POST', '/auth/signup', { email, password: crypto.randomBytes(20).toString('hex'), nickname: '도착' + Date.now().toString(36) })
    token = (await request('GET', '/auth/csrf')).token
    const route = (await request('GET', '/routes?origin=ICN')).find(r => r.flightNumber === 'AF267')
    assert.ok(route, 'requires verified AF267 on an active service day')
    const draft = await request('POST', '/trip-drafts', { routeId: route.id, routeVersion: route.routeVersion })
    const base = '/trip-drafts/' + draft.id
    const seat = await request('PUT', base + '/seat', { expectedVersion: draft.version, confirmedSeatId: '12F', layoutVersion: '1.0.0' })
    const ticket = await request('POST', base + '/ticket', { expectedVersion: seat.version })
    const trip = await request('POST', base + '/board-and-start', { expectedVersion: ticket.version, ticketId: ticket.ticketId, timezone: 'Asia/Seoul', targetMinutes: 25 })
    report.journeyId = trip.id
    report.durationMs = trip.endsMs - trip.startedMs
    assert.equal(trip.phase, 'DEPARTURE')
    await page.addInitScript(() => {
      window.__flightMedia = []
      document.addEventListener('loadeddata', event => {
        const video = event.target
        if (video instanceof HTMLVideoElement) window.__flightMedia.push({
          src: new URL(video.currentSrc).pathname, width: video.videoWidth, height: video.videoHeight,
          loop: video.loop, muted: video.muted, seconds: video.duration,
        })
      }, true)
    })
    await page.goto(origin + '/#/flight')
    await page.waitForFunction(() => window.__flightMedia.some(v => /departure(?:-web)?\.mp4$/.test(v.src)))
    report.stages.push('DEPARTURE')
    shiftJourney(trip, member.id, 1800000)
    await page.reload()
    await page.waitForFunction(() => window.__flightMedia.some(v => /\/cruise(?:-web)?\.mp4$/.test(v.src) && v.loop))
    report.stages.push('CRUISE_AFTER_RELOAD')
    shiftJourney(trip, member.id, 13000)
    await page.waitForFunction(() => window.__flightMedia.some(v => /landing(?:-web)?\.mp4$/.test(v.src) && !v.loop))
    report.media = await page.evaluate(() => window.__flightMedia)
    report.stages.push('LANDING')
    await page.screenshot({ path: path.join(out, 'landing-video.png'), timeout: 25000 })
    await page.getByRole('heading', { name: '도착 라운지' }).waitFor()
    await page.reload()
    await page.getByRole('heading', { name: '도착 라운지' }).waitFor()
    report.stages.push('ARRIVED_AFTER_RELOAD')
    const actual = await request('GET', '/journeys/' + trip.id)
    assert.equal(actual.state, 'ARRIVED')
    assert.equal(actual.endsMs - actual.startedMs, report.durationMs)
    const active = await request('GET', '/me/active-state')
    assert.equal(active.focus.id, trip.focusId)
    assert.equal(active.membership, null)
    const spaces = await request('GET', '/destinations/' + actual.destinationId + '/spaces')
    assert.deepEqual(spaces.map(s => s.slug).sort(), ['eiffel-atelier', 'louvre-secret-study'])
    for (const s of spaces) await page.getByRole('link', { name: new RegExp(s.name) }).waitFor()
    report.arrivalSpaces = spaces.map(s => s.slug)
    report.noReservedStudyMembership = active.membership === null
    report.sameFocusAfterArrival = active.focus.id === trip.focusId
    await page.screenshot({ path: path.join(out, 'arrival-lounge.png') })
    await request('POST', '/focus-sessions/' + active.focus.id + '/end', { expectedVersion: active.focus.version })
  } catch (error) {
    report.failure = String(error)
    throw error
  } finally {
    report.finishedAt = new Date().toISOString()
    fs.writeFileSync(path.join(out, 'arrival-boundary.json'), JSON.stringify(report, null, 2))
    await browser.close()
  }
}

run().catch(error => { console.error(error.message); process.exitCode = 1 })
