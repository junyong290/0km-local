const { chromium } = require('playwright-core');
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386',
  mobile = process.env.ZERO_TOUCH === '1';
const timingOnly = process.env.ZERO_ROOM_TIMING === '1';
const out = path.resolve(__dirname, '../evidence/v51/camera'),
  device = mobile ? 'touch-390' : 'desktop-1440';
const result = { device, startedAt: new Date().toISOString(), checks: [], errors: [] };
const allRooms = ['hangang-sunset', 'gwangalli-ocean', 'eiffel-atelier', 'louvre-secret-study'];
const selectedRooms = process.env.ZERO_ROOM_SLUGS?.split(',') || allRooms;
if (selectedRooms.some((s) => !allRooms.includes(s))) throw Error('Unknown test room');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  delta = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const state = (p) => p.evaluate(async () => await (await fetch('/api/v1/me/active-state')).json());
async function until(fn, limit = 35000, stage = 'state') {
  const end = Date.now() + limit;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(160);
  }
  throw Error(stage + ' timed out');
}
async function use(browser, kind) {
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
    deviceScaleFactor: 1,
  });
  await ctx.route(/\/scene\.ts(\?|$)/, async (route) => {
    const response = await route.fetch(),
      js = await response.text();
    await route.fulfill({
      response,
      body: js.replace(
        'renderer.render(scene, camera)',
        `(window.__roomPose={p:camera.position.toArray(),q:camera.quaternion.toArray(),t:performance.timeOrigin+performance.now(),actors:Object.fromEntries(Array.from(avatars,([id,a])=>[id,a.model.position.toArray()]))},(window.__trace??=[]).push(window.__roomPose),window.__trace.length>900&&window.__trace.shift(),renderer.render(scene,camera))`,
      ),
    });
  });
  await ctx.addInitScript(() => {
    const Native = WebSocket;
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        this.addEventListener('message', (e) => {
          const raw = String(e.data).trimStart().replaceAll('\r\n', '\n'),
            start = raw.indexOf('\n\n');
          if (!raw.startsWith('MESSAGE') || start < 0) return;
          try {
            const update = JSON.parse(raw.slice(start + 2).replace(/\0$/, ''));
            if (update.type === 'MOVEMENT_BATCH') {
              (window.__batches ??= []).push({
                t: performance.timeOrigin + performance.now(),
                serverAt: Date.parse(update.serverTime),
                points: update.payload.members,
              });
              if (window.__batches.length > 120) window.__batches.shift();
            }
          } catch {}
        });
      }
      send(data) {
        if (typeof data === 'string' && data.includes('destination:/app/rooms/move')) {
          try {
            const body = JSON.parse(data.slice(data.indexOf('\n\n') + 2).replace(/\0$/, ''));
            if (body.dx || body.dz) {
              (window.__moveSends ??= []).push({
                at: performance.timeOrigin + performance.now(),
                seq: body.seq,
              });
              if (window.__moveSends.length > 40) window.__moveSends.shift();
            }
          } catch {}
        }
        return super.send(data);
      }
    };
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.code === 'KeyW') window.__wAt = performance.timeOrigin + performance.now();
      },
      true,
    );
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60000);
  page.on('pageerror', (e) => result.errors.push(e.message));
  page.on('response', async (res) => {
    if (res.url().includes('/rooms/') && res.request().method() !== 'GET') {
      const detail = {
        method: res.request().method(),
        path: new URL(res.url()).pathname,
        status: res.status(),
      };
      if (!res.ok()) detail.error = await res.text().catch(() => null);
      (result.commands ??= []).push(detail);
    }
  });
  const moves = [];
  page.on('websocket', (ws) =>
    ws.on('framesent', (f) => {
      const raw = String(f.payload);
      if (raw.includes('/app/rooms/move')) {
        try {
          moves.push(JSON.parse(raw.slice(raw.indexOf('\n\n') + 2).replace(/\0$/, '')));
          if (moves.length > 25) moves.shift();
        } catch {}
      }
    }),
  );
  await page.goto(origin);
  const user = await page.evaluate(
    async ({ stamp, pw, kind }) => {
      const token = (await (await fetch('/api/v1/auth/csrf')).json()).token;
      const r = await fetch('/api/v1/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': token },
        body: JSON.stringify({
          email: kind + '-' + stamp + '@example.invalid',
          nickname: '뷰' + kind + stamp,
          password: pw,
        }),
      });
      if (!r.ok) throw Error('Signup ' + r.status);
      return (await r.json()).id;
    },
    { stamp: Date.now().toString(36), pw: crypto.randomBytes(18).toString('hex'), kind },
  );
  return { ctx, page, user, moves, cdp: await ctx.newCDPSession(page) };
}
const pose = (p) => p.evaluate(() => window.__roomPose);
async function join(a, slug) {
  await a.page.goto('about:blank');
  await a.page.goto(origin + '/#/spaces/' + slug);
  await a.page.waitForURL('**/#/spaces/' + slug);
  await a.page.getByRole('button', { name: '공간 입장', exact: true }).click();
  await a.page.getByText('공동 공부 공간', { exact: true }).waitFor();
  await a.page.locator('.viewport canvas').waitFor();
  await a.page.waitForFunction(
    () => !document.querySelector('.room-loading') && !!window.__roomPose,
  );
}
async function drag(a, withStick = false, cancel = false) {
  const p = a.page,
    r = await p.locator('.viewport canvas').boundingBox(),
    x = r.x + r.width * 0.39,
    y = r.y + r.height * 0.4;
  if (!mobile) {
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + r.width * 0.15, y + r.height * 0.07, { steps: 10 });
    await p.mouse.up();
    return;
  }
  const stick = withStick ? await p.locator('.joystick').boundingBox() : null,
    base = stick
      ? [{ x: stick.x + stick.width * 0.5, y: stick.y + stick.height * 0.23, id: 1 }]
      : [],
    cdp = a.cdp;
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  if (stick) await send('touchStart', base);
  const look = { x, y, id: 2 };
  await send('touchStart', [...base, look]);
  await sleep(160);
  for (let i = 1; i <= 6; i++) {
    await send('touchMove', [...base, { x: x + i * 8, y: y + i * 2, id: 2 }]);
    await sleep(35);
  }
  await send(cancel ? 'touchCancel' : 'touchEnd', []);
  await sleep(220);
}
async function main() {
  const browser = await chromium.launch({
    channel: process.env.ZERO_BROWSER_CHANNEL || 'chrome',
    headless: true,
    args: [
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  });
  try {
    const a = await use(browser, 'local'),
      b = mobile ? null : await use(browser, 'peer'),
      p = a.page;
    for (const slug of selectedRooms) {
      const row = { slug };
      result.checks.push(row);
      await join(a, slug);
      if (b) await join(b, slug);
      await sleep(750);
      await p.bringToFront();
      const before = await state(p),
        initial = await pose(p);
      if (b) {
        await until(async () => !!(await pose(b.page))?.actors?.[a.user]);
        const peer = await pose(b.page),
          start = before.membership.position;
        await p.keyboard.down('w');
        await sleep(650);
        await p.keyboard.up('w');
        await sleep(450);
        row.inputToLocalMs = await p.evaluate(
          ({ p }) => {
            const t = window.__wAt;
            return (
              window.__trace.find(
                (f) => f.t >= t && Math.hypot(...f.p.map((v, i) => v - p[i])) > 0.002,
              )?.t - t
            );
          },
          { p: initial.p },
        );
        const sent = await p.evaluate(() => window.__wAt);
        const firstSend = await p.evaluate((t) => window.__moveSends?.find((m) => m.at >= t), sent);
        row.inputToPeerBatchMs = await b.page.evaluate(
          ({ sent, id, start }) =>
            window.__batches?.find(
              (f) =>
                f.t >= sent &&
                f.points.some(
                  (v) =>
                    v.userId === id && Math.hypot(...v.position.map((x, i) => x - start[i])) > 0.02,
                ),
            )?.t - sent,
          { sent, id: a.user, start },
        );
        row.inputToPeerRenderedMs = await b.page.evaluate(
          ({ sent, id, start }) =>
            window.__trace.find(
              (f) =>
                f.t >= sent &&
                f.actors[id] &&
                Math.hypot(...f.actors[id].map((v, i) => v - start[i])) > 0.002,
            )?.t - sent,
          { sent, id: a.user, start: peer.actors[a.user] },
        );
        const batch = await b.page.evaluate(
          ({ sent, id, start, seq }) =>
            window.__batches.find(
              (f) =>
                f.t >= sent &&
                f.points.some(
                  (m) =>
                    m.userId === id &&
                    m.seq >= seq &&
                    Math.hypot(...m.position.map((x, i) => x - start[i])) > 0.02,
                ),
            ),
          { sent, id: a.user, start, seq: firstSend?.seq },
        );
        if (
          timingOnly &&
          (!firstSend ||
            !Number.isFinite(batch?.serverAt) ||
            !Number.isFinite(row.inputToPeerRenderedMs))
        ) {
          throw Error('Missing timing boundary in ' + slug);
        }
        if (firstSend && Number.isFinite(batch?.serverAt)) {
          row.inputToClientSendMs = firstSend.at - sent;
          row.clientSendToServerBroadcastMs = batch.serverAt - firstSend.at;
          row.serverBroadcastToPeerReceiptMs = batch.t - batch.serverAt;
          row.peerReceiptToRenderMs = row.inputToPeerRenderedMs - (batch.t - sent);
        }
        if (timingOnly) {
          for (const player of [a, b]) {
            await player.page.getByRole('button', { name: '공간 나가기' }).click();
            await player.page.waitForURL('**/#/spaces/' + slug);
          }
          continue;
        }
      }
      await drag(a, mobile, true);
      await sleep(320);
      let standing = await pose(p);
      row.standingAttempts = 1;
      if (mobile && delta(standing.q, initial.q) < 0.04) {
        await sleep(900);
        await drag(a, true, true);
        await sleep(500);
        standing = await pose(p);
        row.standingAttempts = 2;
      }
      row.standingLookDelta = delta(standing.q, initial.q);
      if (delta(standing.q, initial.q) < 0.04) throw Error(slug + ' standing look unchanged');
      row.previousPosition = before.membership.position;
      row.positionAfter = (await state(p)).membership.position;
      row.movesSent = a.moves.slice(-8).map((m) => ({ dx: m.dx, dz: m.dz, seq: m.seq }));
      const snap = await p.evaluate(
        async (id) => (await (await fetch('/api/v1/rooms/' + id + '/snapshot')).json()).self,
        before.membership.roomId,
      );
      row.serverPosition = snap.position;
      row.documentVisibility = await p.evaluate(() => document.visibilityState);
      if (delta(snap.position, before.membership.position) < 0.1)
        throw Error(slug + ' walking unchanged');
      const seat = await p.evaluate(async (slug) => {
        const layout = await (await fetch('/models/' + slug + '.json')).json();
        return layout.seats.toSorted(
          (a, b) =>
            Math.hypot(a.interact[0] - layout.spawn[0], a.interact[2] - layout.spawn[2]) -
            Math.hypot(b.interact[0] - layout.spawn[0], b.interact[2] - layout.spawn[2]),
        )[0].seatId;
      }, slug);
      await p.getByRole('button', { name: '좌석 목록' }).click();
      await p.getByRole('button', { name: seat + ' 좌석' }).click();
      await p.getByRole('button', { name: '일어나기', exact: true }).waitFor();
      await sleep(1650);
      const sitting = await state(p),
        seatPose = await pose(p);
      await drag(a, false, true);
      await sleep(400);
      const turned = await pose(p);
      if (
        sitting.membership.seatId !== seat ||
        delta(seatPose.p, turned.p) > 0.001 ||
        delta(seatPose.q, turned.q) < 0.04
      )
        throw Error(slug + ' seat or look mismatch');
      const message = 'v5.1 ' + slug + ' ' + Date.now().toString(36);
      await p.getByRole('button', { name: '채팅', exact: true }).click();
      const input = p.getByLabel('채팅 메시지');
      await input.fill(message);
      await input.press('End');
      await input.press('w');
      await input.press('Backspace');
      await input.press('Enter');
      await p.locator('.messages').getByText(message, { exact: false }).waitFor();
      if (delta((await pose(p)).p, turned.p) > 0.001) throw Error('Chat moved seated camera');
      await p.reload();
      await p.getByRole('button', { name: '일어나기', exact: true }).waitFor();
      await p.waitForFunction(
        () => !!window.__roomPose && !document.querySelector('.room-loading'),
      );
      const restored = await state(p);
      if (restored.membership.id !== sitting.membership.id || restored.membership.seatId !== seat)
        throw Error('Seat not restored');
      row.frames = await p.evaluate(async () => {
        const camera = document.querySelector('.viewport canvas'),
          gl = camera.getContext('webgl2'),
          debug = gl.getExtension('WEBGL_debug_renderer_info');
        const frames = [],
          start = performance.now();
        let prev = start;
        await new Promise((resolve) => {
          const frame = (now) => {
            if (now > prev) frames.push(now - prev);
            prev = now;
            if (now - start >= 3000) resolve();
            else requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        });
        const sorted = frames.toSorted((a, b) => a - b);
        return {
          renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : 'unknown',
          visible: document.visibilityState,
          frameCount: frames.length,
          elapsedMs: prev - start,
          meanFps: (1000 * frames.length) / (prev - start),
          p95Ms: sorted[Math.floor(0.95 * sorted.length)],
          p99Ms: sorted[Math.floor(0.99 * sorted.length)],
          maxMs: sorted.at(-1),
          over50Ms: frames.filter((ms) => ms > 50).length,
          over100Ms: frames.filter((ms) => ms > 100).length,
        };
      });
      await p.screenshot({ path: path.join(out, device + '-' + slug + '.png') });
      row.seat = seat;
      row.chatAndReload = true;
      await p.getByText('공동 공부 공간', { exact: true }).waitFor();
      await p.getByRole('button', { name: '일어나기', exact: true }).click();
      await until(async () => !(await state(p)).membership.seatId, 35000, 'stand');
      await p.getByRole('button', { name: '공간 나가기' }).click();
      await p.waitForURL('**/#/spaces/' + slug);
      if (b) {
        await b.page.getByRole('button', { name: '공간 나가기' }).click();
        await b.page.waitForURL('**/#/spaces/' + slug);
      }
      await until(async () => !(await state(p)).membership, 35000, 'leave');
      row.cameraShiftMeters = delta(seatPose.p, turned.p);
      row.left = true;
    }
  } catch (e) {
    result.failure = String(e);
    process.exitCode = 1;
  } finally {
    result.finishedAt = new Date().toISOString();
    const name =
      device +
      '-' +
      (timingOnly ? 'timing-' : '') +
      (selectedRooms.length === allRooms.length ? 'rooms' : selectedRooms.join('_'));
    fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
