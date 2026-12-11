const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const out = path.join(__dirname, '../evidence/v52/controls'),
  origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386'
fs.mkdirSync(out, { recursive: true })
;(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  })
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  })
  const report = { began: new Date().toISOString(), checks: [], errors: [], angles: [], origin }
  page.on('pageerror', (e) => report.errors.push(e.message))
  await page.addInitScript(() => {
    const Real = window.AudioContext
    window.audioLog = { contexts: 0, starts: 0, stops: 0, loops: [], analysers: [] }
    window.AudioContext = class extends Real {
      constructor(...args) {
        super(...args)
        window.audioLog.contexts++
      }
      async resume() {
        if (window.failResume) {
          window.failResume = false
          throw new DOMException('Test rejection', 'NotAllowedError')
        }
        return super.resume()
      }
      createBufferSource() {
        const s = super.createBufferSource(),
          start = s.start.bind(s),
          stop = s.stop.bind(s)
        s.start = (...a) => {
          window.audioLog.starts++
          window.audioLog.loops.push([s.loop, s.loopStart, s.loopEnd])
          return start(...a)
        }
        s.stop = (...a) => {
          window.audioLog.stops++
          return stop(...a)
        }
        return s
      }
      createDynamicsCompressor() {
        const n = super.createDynamicsCompressor(),
          an = this.createAnalyser(),
          native = n.connect.bind(n)
        n.connect = (dest) => {
          native(an)
          return an.connect(dest)
        }
        window.audioLog.analysers.push(an)
        window.audioLog.ctx = this
        return n
      }
    }
  })
  await page.route(/\/scene\.ts(?:\?|$)/, async (route) => {
    const response = await route.fetch()
    const code = (await response.text()).replace(
      'renderer.render(scene, camera)',
      '(window.roomCamera={p:camera.position.toArray(),q:camera.quaternion.toArray()},renderer.render(scene,camera))',
    )
    await route.fulfill({ response, body: code })
  })
  const state = () =>
    page.evaluate(() => {
      const a = window.audioLog,
        an = a.analysers.at(-1),
        b = new Float32Array(2048)
      if (an) an.getFloatTimeDomainData(b)
      return {
        state: a.ctx?.state,
        time: a.ctx?.currentTime,
        contexts: a.contexts,
        active: a.starts - a.stops,
        starts: a.starts,
        stops: a.stops,
        rms: Math.sqrt(b.reduce((n, v) => n + v * v, 0) / b.length),
        peak: b.reduce((n, v) => Math.max(n, Math.abs(v)), 0),
        loops: a.loops,
      }
    })
  const nav = async (hash) => {
    await page.evaluate((h) => (location.hash = h), hash)
    await page.waitForTimeout(200)
  }
  const shot = async (n) =>
    page.screenshot({ path: path.join(out, n + '.jpg'), type: 'jpeg', quality: 83 })
  try {
    await page.goto(origin + '/#/rooms/hangang-sunset?preview=1')
    await page.waitForFunction(() => !!window.roomCamera, null, { timeout: 120000 })
    const canvas = page.locator('.viewport canvas'),
      rect = await canvas.boundingBox()
    async function orientation(label) {
      const x = rect.x + rect.width * 0.49,
        y = rect.y + rect.height * 0.46
      const pose = () => page.evaluate(() => window.roomCamera)
      const forward = ([x, y, z, w]) => [
        -2 * (x * z + w * y),
        -2 * (y * z - w * x),
        -(1 - 2 * x * x - 2 * y * y),
      ]
      for (const [name, dx, dy, axis, sign] of [
        ['left', -52, 0, 'x', 1],
        ['right', 52, 0, 'x', -1],
        ['down', 0, 38, 'y', 1],
        ['up', 0, -38, 'y', -1],
      ]) {
        const before = await pose()
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x + dx, y + dy, { steps: 6 })
        // Walking free-look is temporary. Measure the drag before releasing it.
        await page.waitForTimeout(160)
        const after = await pose()
        await page.mouse.up()
        await page.waitForTimeout(550)
        const [qx, qy, qz, qw] = before.q,
          right = [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy + qz * qw), 2 * (qx * qz - qy * qw)]
        const f = forward(after.q),
          prev = forward(before.q),
          d = f.map((n, i) => n - prev[i]),
          shift = axis === 'y' ? d[1] : d.reduce((sum, v, i) => sum + v * right[i], 0)
        const delta = Math.hypot(...after.p.map((v, i) => v - before.p[i]))
        report.angles.push({ label, name, shift, delta })
        assert.ok(shift * sign > 0.025, label + ' ' + name + ' direction ' + shift)
        if (label === 'seated') assert.ok(delta < 0.015)
      }
    }
    await orientation('standing')
    await page.getByRole('button', { name: '좌석 목록', exact: true }).click()
    await page.getByRole('button', { name: 'seat_001 좌석' }).click()
    await page.waitForTimeout(900)
    await orientation('seated')
    await page.getByRole('button', { name: '시선 설정', exact: true }).click()
    await page.getByText('감도', { exact: false }).first().waitFor()
    await page.getByRole('button', { name: '시선 설정 닫기' }).click()
    await page.getByRole('button', { name: '환경음 음량' }).click()
    assert.equal((await state()).contexts, 0)
    await page.getByRole('button', { name: '공간 추천', exact: true }).click()
    await page.evaluate(() => (window.failResume = true))
    await page.getByRole('button', { name: '소리 켜기', exact: true }).click()
    await page.getByText(/재생을 시작할 수 없습니다/).waitFor()
    assert.equal((await state()).active, 0)
    await page.getByRole('button', { name: '소리 켜기', exact: true }).click()
    for (const box of await page.locator('.mix-track input[type=checkbox]').all()) await box.check()
    await page.waitForFunction(() => window.audioLog.starts - window.audioLog.stops === 8)
    const master = page.getByRole('slider', { name: '전체 음량', exact: true })
    await master.fill('1')
    for (const slider of await page.locator('.mix-track input[type=range]').all())
      await slider.fill('1')
    await page.getByRole('button', { name: '프리셋 저장' }).click()
    await page.waitForTimeout(750)
    await page.bringToFront()
    let mixed = await state()
    for (let attempt = 0; attempt < 20 && mixed.rms < 0.001; attempt++) {
      await page.waitForTimeout(200)
      mixed = await state()
    }
    report.checks.push({ eightTracks: mixed })
    assert.ok(mixed.rms > 0.001 && mixed.peak < 1, JSON.stringify(mixed))
    await shot('room-mixer')
    await page.getByRole('button', { name: '패널 닫기' }).click()
    assert.equal((await state()).active, 8)
    await page.getByRole('button', { name: '환경음 음량' }).click()
    await page.getByRole('button', { name: '전체 음소거' }).click()
    assert.equal((await state()).active, 0)
    await page.getByRole('button', { name: '공간 추천', exact: true }).click()
    assert.equal(await page.locator('.mix-track input:checked').count(), 2)
    await page.getByRole('button', { name: '불러오기', exact: true }).click()
    assert.equal(await page.locator('.mix-track input:checked').count(), 8)
    for (let i = 0; i < 10; i++) {
      const name = i % 2 ? '한강 노을 카페' : '광안리 오션 카페',
        slug = i % 2 ? 'hangang-sunset' : 'gwangalli-ocean'
      await nav('/rooms/' + slug + '?preview=1&mode=2d')
      await page.locator('.room h1').filter({ hasText: name }).waitFor({ timeout: 100000 })
      await page.locator('.map-stage svg').waitFor({ timeout: 100000 })
      await page.getByRole('button', { name: '환경음 음량' }).click()
      report.checks.push({
        remount: i + 1,
        buttons: await page.locator('.sound-mix button:visible').allTextContents(),
      })
      await page.getByRole('button', { name: '소리 켜기', exact: true }).click()
      await page.waitForFunction(() => window.audioLog.starts - window.audioLog.stops === 8)
      await page.getByRole('button', { name: '전체 음소거', exact: true }).click()
      assert.equal((await state()).active, 0)
    }
    report.checks.push({ afterTenRemounts: await state() })
    assert.equal((await state()).contexts, 1)
    await page.getByRole('button', { name: '소리 켜기', exact: true }).click()
    await nav('/rooms/eiffel-atelier?preview=1&mode=2d')
    await page.locator('.room h1').filter({ hasText: '에펠 아틀리에' }).waitFor({ timeout: 90000 })
    await page.getByRole('button', { name: '환경음 음량' }).click()
    await page.getByRole('button', { name: '전체 음소거', exact: true }).waitFor({ timeout: 15000 })
    await page.waitForFunction(() => window.audioLog.starts - window.audioLog.stops === 8)
    report.checks.push({ persistentAudibleMix: await state() })
    await page.getByRole('button', { name: '전체 음소거', exact: true }).click()
    report.pass = true
  } catch (e) {
    report.errors.push(e.stack)
    report.atFailure = {
      url: page.url(),
      body: (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-750),
      sound: await state().catch(() => null),
    }
    process.exitCode = 1
  } finally {
    report.finished = new Date().toISOString()
    fs.writeFileSync(path.join(out, 'room-controls.json'), JSON.stringify(report, null, 2))
    console.log(report.pass || report.errors)
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
