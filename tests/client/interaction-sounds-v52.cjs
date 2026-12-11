const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright-core')

const origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386'
const repo = path.resolve(__dirname, '../..')
const out = path.join(repo, 'tests/evidence/v52/controls/effects.json')
const report = {
  origin, started: new Date().toISOString(), errors: [], checks: [],
  audioOutput: 'Chromium real-time silent Web Audio sink, signal measured; no physical speaker audit',
  scope: 'Shipping Vue and Web Audio in desktop Chrome. The aircraft preview has no journey. Room HTTP membership, rejected/approved commands and peer STOMP are a local browser fixture; no production writes reach the server.',
}

// Observe real Web Audio output without touching the Vue components or synthesizer.
function observeAudio() {
  const Real = window.AudioContext
  const log = window.soundProof = { contexts: 0, shots: [], loops: 0 }
  window.AudioContext = class extends Real {
    constructor(...args) { super({ ...args[0], sinkId: { type: 'none' } }); log.contexts++ }
    async resume() {
      if (window.rejectNextSound) {
        window.rejectNextSound = false
        throw new DOMException('simulated policy', 'NotAllowedError')
      }
      return super.resume()
    }
    createBufferSource() {
      const source = super.createBufferSource()
      const connect = source.connect.bind(source), start = source.start.bind(source)
      let dest
      source.connect = (node, ...args) => { dest = node; return connect(node, ...args) }
      source.start = (...args) => {
        if (source.loop) log.loops++
        else {
          const data = source.buffer.getChannelData(0)
          const item = {
            seconds: source.buffer.duration, volume: dest.gain.value,
            inputPeak: data.reduce((p, v) => Math.max(p, Math.abs(v)), 0),
            edges: [data[0], data[data.length - 1]], outputPeak: 0, ended: false,
          }
          log.shots.push(item)
          const analyser = this.createAnalyser()
          analyser.fftSize = 1024
          dest.connect(analyser)
          const samples = new Float32Array(1024)
          const observe = () => {
            analyser.getFloatTimeDomainData(samples)
            item.outputPeak = samples.reduce((p, v) => Math.max(p, Math.abs(v)), item.outputPeak)
          }
          const clock = setInterval(observe, 6)
          source.addEventListener('ended', () => {
            observe(); clearInterval(clock); analyser.disconnect(); item.ended = true
          }, { once: true })
        }
        return start(...args)
      }
      return source
    }
  }
}

async function roomFixture(page) {
  const layout = JSON.parse(fs.readFileSync(path.join(repo, 'client/public/models/louvre-secret-study.json'), 'utf8'))
  const seat = layout.seats[0], room = 'qa-effects-room'
  const self = { id: 'self-membership', roomId: room, userId: 'sound-qa', nickname: 'Sound QA',
    controllerVersion: 1, version: 1, seatId: null, position: seat.interact, assetVersion: layout.assetVersion }
  const peer = { ...self, id: 'peer-membership', userId: 'sound-peer', nickname: 'Peer' }
  let version = 1, socket, pending
  await page.routeWebSocket('**/ws', (ws) => {
    socket = ws
    ws.onMessage((frame) => {
      if (String(frame).startsWith('CONNECT\n')) ws.send('CONNECTED\nversion:1.2\n\n\0')
    })
  })
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request(), part = new URL(req.url()).pathname.replace('/api/v1', '')
    const json = (value, status = 200) => route.fulfill({ status, json: value })
    if (part === '/me') return json({ id: self.userId, nickname: self.nickname })
    if (part === '/me/active-state') return json({ membership: self, journey: null, focus: null })
    if (part === '/spaces') return json([{ slug: layout.slug, roomId: room, name: '루브르 비밀 공부방' }])
    if (part === '/auth/csrf') return json({ token: 'local-browser-fixture' })
    if (part.endsWith('/snapshot')) return json({ roomVersion: version, self, members: [self, peer] })
    if (part.endsWith('/seat') && ['PUT','DELETE'].includes(req.method())) {
      const success = await new Promise((resolve) => { pending = resolve })
      pending = undefined
      if (!success) return json({ code: 'SEAT_OCCUPIED' }, 409)
      self.seatId = req.method() === 'DELETE' ? null : seat.seatId
      self.version++; version++
      return json(self)
    }
    if (req.method() !== 'GET') throw Error('Unexpected write ' + req.method() + ' ' + part)
    return json([])
  })
  return {
    async reply(success) {
      for (let i = 0; !pending && i < 80; i++) await page.waitForTimeout(75)
      assert.ok(pending, 'Room request reached the intercept'); pending(success)
    },
    peerSeat() {
      peer.seatId = layout.seats[1].seatId
      assert.ok(socket)
      socket.send('MESSAGE\nsubscription:room-events\n\n' + JSON.stringify({
        type: 'SEAT_CHANGED', roomId: room, roomVersion: ++version,
        payload: { member: { membershipId: peer.id, userId: peer.userId, seatId: peer.seatId } },
      }) + '\0')
    },
  }
}

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(30000)
  page.on('pageerror', e => report.errors.push(e.message))
  await page.addInitScript(observeAudio)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const log = () => page.evaluate(() => window.soundProof)
  async function shots(expected, label) {
    await page.waitForFunction(n => window.soundProof.shots.length >= n && window.soundProof.shots.every(s => s.ended), expected)
    const result = await log()
    assert.equal(result.shots.length, expected, label)
    report.checks.push({ label, shots: expected, contexts: result.contexts, loopsStarted: result.loops })
    return result
  }
  try {
    // Block all database mutations during aircraft preview, including unexpected application writes.
    await page.route('**/api/v1/**', r => r.request().method() === 'GET' ? r.continue() : r.abort())
    await page.goto(origin + '/#/flight')
    await page.bringToFront()
    await page.getByRole('button', { name: /기체·좌석 미리보기|항공기 미리보기/ }).click()
    await page.getByLabel('효과음 설정').click()
    assert.equal((await log()).contexts, 0)
    await page.evaluate(() => { window.rejectNextSound = true })
    await button('효과음 켜기').click()
    await page.getByText(/효과음을 켤 수 없습니다/).waitFor()
    await shots(0, 'First explicit enable rejected; no source playback')
    await button('효과음 켜기').click()
    await shots(1, 'Enable feedback')
    await page.getByLabel('효과음 음량').fill('0.25')
    await page.getByLabel('효과음 설정').click()
    await button('객실 단면 보기').click()
    await button('좌석표').click()
    await button('05A').click()
    await shots(2, 'Local seat selection exactly once')
    await page.getByRole('button', { name: /좌석 확정/ }).click()
    const track = page.locator('.tear-track')
    await track.waitFor()
    const rect = await track.boundingBox(), x = rect.x + rect.width / 2
    const top = rect.y + 22, bottom = rect.y + rect.height - 22
    await page.mouse.click(x, bottom)
    await page.mouse.move(x, top)
    await page.mouse.down()
    await page.mouse.move(x, (top + bottom) / 2, { steps: 16 })
    await page.mouse.up()
    await shots(2, 'Endpoint-only click and interrupted partial tear stay silent')
    await page.mouse.down()
    await page.mouse.move(x, bottom, { steps: 20 })
    await page.mouse.up()
    await button('절취 완료').waitFor()
    assert.ok(await button('절취 완료').isDisabled())
    report.flight = await shots(3, 'Resumed tear completes once')
    assert.ok(report.flight.shots[2].seconds > 0.18)
    assert.equal(report.flight.shots[2].volume, 0.25)
    assert.equal(report.flight.loops, 0)
    const fixture = await roomFixture(page)
    // A new navigation gives the separate test identity its own clean preferences and mixer.
    await page.goto('about:blank')
    await page.goto(origin + '/#/rooms/louvre-secret-study?mode=2d')
    await button('환경음 음량').click()
    assert.equal((await log()).contexts, 0)
    await button('효과음 켜기').click()
    await shots(1, 'Second identity had effects off; explicit enable owns its feedback')
    await page.getByLabel('효과음 음량').fill('0.60')
    await button('패널 닫기').click()
    fixture.peerSeat()
    await button('좌석 목록').click()
    await page.waitForFunction(() => document.querySelector('[aria-label="seat_002 좌석"]')?.disabled)
    await button('패널 닫기').click()
    await shots(1, 'Peer STOMP seat changed the visible roster, no local door sound')
    const sit = page.getByRole('button', { name: /앉기\s*01/ })
    await sit.click()
    await shots(1, 'Local request awaiting approval')
    await fixture.reply(false)
    await page.getByText(/다른 회원이 이 자리에 먼저/).waitFor()
    await shots(1, 'Rejected local entry remains silent')
    await sit.click()
    await fixture.reply(true)
    await shots(2, 'Approved local door entry')
    await button('일어나기').click()
    await fixture.reply(true)
    await shots(3, 'Approved local door exit')
    await button('환경음 음량').click()
    await button('공간 추천').click()
    await button('소리 켜기').click()
    await page.waitForFunction(() => window.soundProof.loops === 1)
    await button('효과음 끄기').click()
    await button('패널 닫기').click()
    await sit.click()
    await fixture.reply(true)
    await button('일어나기').waitFor()
    report.room = await shots(3, 'Muted effects leave the selected ambience running')
    assert.equal(report.room.contexts, 1)
    assert.equal(report.room.loops, 1)
    assert.ok(report.room.shots.slice(1).every(s => Math.abs(s.seconds - 0.14) < 0.001 && Math.abs(s.volume - 0.6) < 0.001))
    for (const item of [...report.flight.shots, ...report.room.shots]) {
      assert.ok(item.inputPeak > 0 && item.ended)
      assert.ok(item.edges.every(v => Math.abs(v) < 0.00001))
    }
    assert.ok(report.flight.shots[2].outputPeak > 0)
    assert.ok(report.room.shots.slice(1).some(s => s.outputPeak > 0))
    assert.equal(report.errors.length, 0)
    report.pass = true
  } catch (error) {
    report.errors.push(String(error.stack || error))
    report.atFailure = { url: page.url(), body: (await page.locator('body').innerText().catch(() => '')).slice(-1400), audio: await log().catch(() => null) }
    process.exitCode = 1
  } finally {
    report.finished = new Date().toISOString()
    await browser.close()
    fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n')
    console.log(report.pass || report.errors)
  }
})().catch(e => { console.error(e); process.exitCode = 1 })
