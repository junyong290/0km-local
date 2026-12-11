// Uninstrumented Vite build and native Chrome/Playwright video recorder. The route expiry
// check runs only after closing the recorded tab, in a fresh context with the same test session.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { execFileSync } = require('node:child_process');
const checkHistoricalRoute = require('./route-snapshot-v52.cjs');
const origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386';
const out = path.resolve(__dirname, '../evidence/v52/flight');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function request(context, method, endpoint, data) {
  const csrf =
    method === 'GET'
      ? {}
      : {
          'X-CSRF-TOKEN': (await (await context.request.get(origin + '/api/v1/auth/csrf')).json())
            .token,
          'Idempotency-Key': crypto.randomUUID(),
        };
  const r = await context.request.fetch(origin + '/api/v1' + endpoint, {
    method,
    headers: csrf,
    data,
  });
  assert.ok(r.ok(), endpoint + ' HTTP ' + r.status());
  return r.json();
}
async function main() {
  const raw = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-final-film-'));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: raw, size: { width: 1152, height: 720 } },
  });
  const result = { origin, catalog: 'real API', steps: [], errors: [] };
  let p, followup, media, canonical;
  const note = async (stage) => {
    result.steps.push(stage);
    console.log(stage);
    await p.screenshot({ path: path.join(out, 'final-' + stage + '.png'), timeout: 35000 });
  };
  const ready = (mode) =>
    p
      .locator('[data-camera-mode="' + mode + '"]:not(:has(.boarding-status))')
      .waitFor({ timeout: 45000 });
  try {
    const seed = Date.now().toString(36);
    await request(context, 'POST', '/auth/signup', {
      email: 'final-' + seed + '@example.invalid',
      nickname: '여행' + seed,
      password: crypto.randomUUID(),
    });
    const routes = await request(context, 'GET', '/routes');
    const route = routes.find((r) => r.arrivalAirport === 'LAX');
    assert.ok(route?.originAirportInfo && route?.arrivalAirportInfo);
    p = await context.newPage();
    p.on('pageerror', (e) => result.errors.push(e.message));
    result.mediaRequests = [];
    p.on('response', (response) => {
      const url = new URL(response.url());
      if (url.pathname.endsWith('.mp4'))
        result.mediaRequests.push({
          path: url.pathname,
          status: response.status(),
          range: response.request().headers().range,
          contentRange: response.headers()['content-range'],
        });
    });
    await p.addInitScript(() => {
      window.__videoEvents = [];
      for (const name of ['loadedmetadata', 'canplay', 'playing', 'waiting', 'stalled', 'error'])
        document.addEventListener(
          name,
          (e) => {
            const v = e.target;
            if (!(v instanceof HTMLVideoElement) || !v.currentSrc) return;
            if (window.__videoEvents.length < 80)
              window.__videoEvents.push({
                event: name,
                src: new URL(v.currentSrc).pathname,
                time: v.currentTime,
                ready: v.readyState,
                network: v.networkState,
                error: v.error?.code,
              });
          },
          true,
        );
    });
    await p.goto(origin + '/#/flight');
    await p.getByLabel('공부 시간 (분)').fill(String(route.durationMinutes));
    await p.locator('input[type=search]').fill('LAX');
    const destination = p.getByRole('button', { name: /ICN → LAX/ });
    await destination.waitFor();
    await note('destination');
    await destination.click();
    await ready('exterior');
    await note('exterior');
    await p.getByRole('button', { name: '객실 단면 보기' }).click();
    await ready('cutaway');
    await note('cutaway');
    const measured = JSON.parse(
      fs.readFileSync(path.join(out, 'seat-hit-test.json'), 'utf8'),
    ).viewports.find((v) => v.name === 'guest');
    const [px, py] = measured.clickable['05A'];
    const r = await p.locator('.boarding-canvas canvas').boundingBox();
    const x = r.x + (px * r.width) / measured.width,
      y = r.y + (py * r.height) / measured.height;
    await p.mouse.move(x, y);
    await p.locator('.seat-pin').filter({ hasText: '05A' }).waitFor();
    await p.mouse.click(x, y);
    await ready('seated');
    await note('seated');
    await p.getByRole('button', { name: /05A 좌석 확정/ }).click();
    const line = p.locator('.tear-track');
    await line.waitFor();
    await note('ticket');
    const t = await line.boundingBox(),
      left = t.x + t.width / 2,
      top = t.y + 22,
      end = t.y + t.height - 22;
    await p.mouse.move(left, top);
    await p.mouse.down();
    await p.mouse.move(left, (top + end) / 2, { steps: 18 });
    await note('half-torn');
    await p.mouse.move(left, end, { steps: 18 });
    await p.mouse.up();
    await p.locator('.air-player video').waitFor({ timeout: 45000 });
    for (let i = 0; i < 24; i++) {
      media = await p
        .locator('.air-player video')
        .evaluate((v) => ({
          source: new URL(v.currentSrc, location.href).pathname,
          ready: v.readyState,
          time: v.currentTime,
          width: v.videoWidth,
          height: v.videoHeight,
          paused: v.paused,
          error: v.error?.code,
        }));
      if (media.ready >= 2 && media.time > 0.15 && !media.paused) break;
      const manual = p
        .getByRole('button', { name: /^직접 재생$|^다시 시도$|버퍼링 중 · 다시 불러오기/ })
        .first();
      if ((i === 4 || i === 15) && (await manual.isVisible())) await manual.click();
      await wait(900);
    }
    assert.ok(media.ready >= 2 && media.time > 0.15 && !media.paused, JSON.stringify(media));
    result.departure = media;
    assert.match(media.source, /\/departure(?:-web)?\.mp4$/);
    result.mediaEvents = await p.evaluate(() => window.__videoEvents);
    const state = await request(context, 'GET', '/me/active-state');
    canonical = await request(context, 'GET', '/journeys/' + state.journey.id);
    assert.equal(canonical.routeSnapshot.arrivalAirport, 'LAX');
    assert.equal(canonical.focusId, state.focus.id);
    assert.equal(canonical.seatId, '05A');
    result.journey = {
      id: canonical.id,
      focusId: canonical.focusId,
      seat: canonical.seatId,
      durationMs: canonical.endsMs - canonical.startedMs,
    };
    await note('departure');
    await wait(1300);
    const storage = await context.storageState(),
      film = p.video();
    followup = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      storageState: storage,
      reducedMotion: 'reduce',
    });
    await context.close();
    result.recording = 'boarding-final.webm';
    const destinationFile = path.join(out, result.recording);
    await film.saveAs(destinationFile);
    await film.delete();
    const ff = process.env.ZERO_TEST_FFMPEG || 'ffmpeg';
    execFileSync(
      ff,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-threads',
        '1',
        '-i',
        destinationFile,
        '-f',
        'null',
        '-',
      ],
      { windowsHide: true },
    );
    result.decodedRecording = true;
    const q = await followup.newPage();
    await q.goto(origin + '/#/flight');
    await checkHistoricalRoute(q, canonical.id, out);
    result.snapshot = true;
  } catch (e) {
    result.failure = String(e);
    if (p && !p.isClosed())
      result.mediaEvents = await p.evaluate(() => window.__videoEvents).catch(() => []);
    process.exitCode = 1;
  } finally {
    const apiContext = followup || context;
    try {
      const state = await request(apiContext, 'GET', '/me/active-state');
      if (state.journey)
        await request(apiContext, 'POST', '/journeys/' + state.journey.id + '/cancel', {
          expectedVersion: state.journey.version,
        });
      if (state.focus)
        await request(apiContext, 'POST', '/focus-sessions/' + state.focus.id + '/end', {
          expectedVersion: state.focus.version,
        });
      result.cleanedUp = true;
    } catch (e) {
      result.cleanupError = String(e);
    }
    if (followup && result.snapshot) {
      try {
        const q = followup.pages()[0];
        await followup.clearCookies();
        await q.goto(origin + '/?layout-proof=768#/flight?view=cutaway&preview=1');
        await q.locator('[data-camera-mode="cutaway"]:not(:has(.boarding-status))').waitFor();
        await q.screenshot({ path: path.join(out, 'tablet-cutaway.png') });
        await q.getByRole('button', { name: '좌석표', exact: true }).click();
        await q.getByRole('button', { name: '06C', exact: true }).click();
        await q.locator('[data-camera-mode="seated"]').waitFor();
        await q.getByRole('button', { name: /06C 좌석 확정/ }).click();
        await q.locator('.tear-track').waitFor();
        await q.screenshot({ path: path.join(out, 'tablet-ticket.png') });
        result.tablet = await q.evaluate(() => ({
          width: innerWidth,
          height: innerHeight,
          canvases: document.querySelectorAll('.boarding-canvas canvas').length,
          stage: document.querySelector('.journey-prep').dataset.stage,
          controlBottom: Math.max(
            ...Array.from(
              document.querySelectorAll('.boarding-dock button'),
              (el) => el.getBoundingClientRect().bottom,
            ),
          ),
        }));
        assert.ok(result.tablet.controlBottom <= 1024);
      } catch (e) {
        result.tabletError = String(e);
        process.exitCode = 1;
      }
    }
    await browser.close();
    fs.writeFileSync(path.join(out, 'final.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    for (const f of fs.readdirSync(raw))
      if (/^\w+\.webm$/.test(f)) fs.unlinkSync(path.join(raw, f));
    if (!fs.readdirSync(raw).length) fs.rmdirSync(raw);
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
