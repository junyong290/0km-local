const { chromium } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const out = path.resolve(__dirname, '../evidence/client'),
  origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386'
const report = { startedAt: new Date().toISOString(), checks: [], errors: [], claims: [] }
;(async () => {
  const browser = await chromium.launch({
    channel: process.env.ZERO_BROWSER_CHANNEL || 'chrome',
    ...(process.env.ZERO_BROWSER_PATH ? { executablePath: process.env.ZERO_BROWSER_PATH } : {}),
    headless: true,
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  })
  const pages = []
  const snapshots = async (p) =>
    p.evaluate(async () => {
      const a = await (await fetch('/api/v1/me/active-state')).json()
      if (!a.membership) return a
      const s = await (await fetch('/api/v1/rooms/' + a.membership.roomId + '/snapshot')).json()
      return {
        focus: a.focus,
        self: s.self,
        members: s.members.map((m) => ({ id: m.id, userId: m.userId, seatId: m.seatId })),
      }
    })
  try {
    for (let i = 0; i < 2; i++) {
      const p = await browser.newPage({
        viewport: { width: i ? 700 : 1024, height: i ? 650 : 720 },
        reducedMotion: 'reduce',
      })
      pages.push(p)
      p.setDefaultTimeout(65000)
      p.on('pageerror', (e) => report.errors.push(e.message))
      p.on('response', (r) => {
        if (r.url().endsWith('/seat') && r.request().method() === 'PUT')
          report.claims.push({ actor: i, status: r.status() })
      })
      await p.goto(origin, { waitUntil: 'domcontentloaded' })
      const ok = await p.evaluate(
        async ({ pw, suffix }) => {
          const csrf = (await (await fetch('/api/v1/auth/csrf')).json()).token
          return (
            await fetch('/api/v1/auth/signup', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf },
              body: JSON.stringify({
                email: 'booth-' + suffix + '@example.invalid',
                password: pw,
                nickname: '부스' + suffix,
              }),
            })
          ).status
        },
        { pw: crypto.randomBytes(18).toString('hex'), suffix: i + '-' + Date.now().toString(36) },
      )
      if (ok !== 200) throw Error('test signup ' + ok)
      await p.goto(origin + '/#/spaces/louvre-secret-study')
      await p.reload()
      await p.getByRole('button', { name: '평면도로 입장', exact: true }).click()
      await p.getByText('공동 공부 공간', { exact: true }).waitFor()
      await p.waitForFunction(() => !document.querySelector('.room-loading'))
    }
    const [a, b] = pages
    const before = await snapshots(a)
    if (before.members.length < 2) throw Error('roster mismatch')
    await Promise.all(pages.map((p) => p.getByRole('button', { name: '좌석 목록' }).click()))
    await Promise.all(pages.map((p) => p.getByRole('button', { name: 'seat_001 좌석' }).click()))
    await Promise.any(
      pages.map((p) =>
        p.getByRole('button', { name: '일어나기', exact: true }).waitFor({ timeout: 90000 }),
      ),
    )
    await new Promise((r) => setTimeout(r, 2300))
    const snap = await snapshots(a),
      claims = snap.members.filter((m) => m.seatId === 'seat_001')
    if (claims.length !== 1) throw Error('Expected one occupant')
    const winner = claims[0].userId === snap.self.userId ? a : b,
      other = winner === a ? b : a
    report.checks.push({
      check: 'one shared Louvre room, concurrent seat request',
      members: snap.members.length,
      room: snap.self.roomId,
      claims: claims.length,
      seat: 'seat_001',
      focus: (await snapshots(winner)).focus,
    })
    await winner.getByRole('button', { name: '평면도 전환' }).click()
    await winner.locator('.viewport canvas').waitFor()
    await winner.waitForTimeout(1500)
    await winner.screenshot({ path: path.join(out, 'louvre-study-booth.png') })
    await Promise.all(
      pages.map((p) => p.getByRole('button', { name: '채팅', exact: true }).click()),
    )
    await winner.getByRole('textbox', { name: '채팅 메시지' }).fill('부스 공용 채팅 확인')
    await winner.getByRole('button', { name: '전송' }).click()
    await other.getByText('부스 공용 채팅 확인', { exact: false }).waitFor()
    report.checks.push({ check: 'room chat received by other participant while booth closed' })
    await winner.getByRole('button', { name: '패널 닫기' }).click()
    await winner.reload()
    await winner.getByRole('button', { name: '일어나기', exact: true }).waitFor()
    const rec = await snapshots(winner)
    if (rec.self.seatId !== 'seat_001') throw Error('seat lost after reload')
    report.checks.push({
      check: 'refresh restores occupied booth',
      membershipId: rec.self.id,
      controllerVersion: rec.self.controllerVersion,
    })
    await winner.getByRole('button', { name: '일어나기', exact: true }).click()
    await winner.getByRole('button', { name: '공간 나가기' }).click()
    await other.getByRole('button', { name: '패널 닫기' }).click()
    await other.getByRole('button', { name: '공간 나가기' }).click()
    report.checks.push({
      check: 'both left',
      memberships: await Promise.all(pages.map(async (p) => (await snapshots(p)).membership)),
    })
  } catch (e) {
    report.failure = String(e)
    report.text = await Promise.all(
      pages.map(async (p) => (await p.locator('body').innerText()).slice(-800)),
    )
    process.exitCode = 1
  } finally {
    report.finishedAt = new Date().toISOString()
    fs.writeFileSync(path.join(out, 'booth-browser.json'), JSON.stringify(report, null, 2))
    console.log(JSON.stringify(report))
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
