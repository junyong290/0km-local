// Run only against Start-Studio -Check. No account or recovery information is recorded.
const { chromium } = require('playwright-core'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { randomUUID } = require('node:crypto');
const guest = process.env.STUDIO_GUEST_ONLY === '1',
  base = guest ? 'http://127.0.0.1:18388/' : 'http://127.0.0.1:18390/',
  native = process.env.STUDIO_NATIVE_GPU === '1',
  out = path.resolve(
    __dirname,
    '../../server/.runtime/check/evidence/daylight/ui',
    native ? 'native' : '.',
  );
fs.mkdirSync(out, { recursive: true });
const run = process.argv[2] || 'preview',
  mobile = run === 'mobile',
  data = { run, errors: [], steps: [] };
if (guest && !['preview', 'mobile'].includes(run))
  throw Error('Only guest previews on the personal instance');
async function main() {
  const browser = await chromium.launch({
    channel: 'chrome',
    timeout: 120000,
    args: [
      ...(native ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
      '--autoplay-policy=no-user-gesture-required',
      '--renderer-process-limit=2',
    ],
  });
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    hasTouch: mobile,
    isMobile: mobile,
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(120000);
  p.on('pageerror', (e) => data.errors.push(e.message));
  p.on('crash', () => {
    data.errors.push('Chrome renderer crashed');
    console.log('Renderer crash');
  });
  p.on('response', (r) => {
    if (
      /active-state|favorites|journeys\/|departure-web|cruise-web/.test(new URL(r.url()).pathname)
    )
      console.log(
        'Response',
        new URL(r.url()).pathname
          .split('/')
          .at(-1)
          ?.replace(/[a-f0-9-]{20,}/g, 'trip'),
        r.status(),
      );
  });
  p.on('response', (r) => {
    if (r.url().includes('/board-and-start')) {
      data.boardStatus = r.status();
      console.log('Board response', r.status());
    }
  });
  const btn = (name) => p.getByRole('button', { name, exact: typeof name === 'string' }),
    go = (s) => p.goto(base + '#/' + s),
    wait = (n) => p.waitForTimeout(n);
  const save = () => fs.writeFileSync(path.join(out, run + '.json'), JSON.stringify(data, null, 2));
  const snap = async (n) => {
    if (run === 'phases') n = 'phase-' + n;
    await wait(380);
    await p.screenshot({ path: path.join(out, n + '.jpg'), quality: 89, timeout: 100000 });
    console.log(n);
    data.steps.push(n);
    save();
  };
  const ready = async (m) => {
    await p.locator('[data-camera-mode="' + m + '"] canvas').waitFor();
    await p.locator('.boarding-status').waitFor({ state: 'hidden' });
  };
  const pick = async (id) => {
    await btn('좌석표').click();
    await btn(id).click();
    await ready('seated');
  };
  const drag = async (x, y, dx, dy) => {
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + dx, y + dy, { steps: 9 });
    await p.mouse.up();
    await wait(550);
  };
  const metrics = async () => {
    // Count only animation frames in which the actual WebGL canvas draws the scene.
    const measure = p.evaluate(
      () =>
        new Promise((resolve) => {
          const gl = document.querySelector('.boarding-canvas canvas').getContext('webgl2');
          const methods = [
            'drawArrays',
            'drawElements',
            'drawArraysInstanced',
            'drawElementsInstanced',
          ];
          const draw = new Map(methods.map((name) => [name, gl[name]]));
          let dirty = false,
            frames = 0;
          for (const name of methods)
            gl[name] = function (...args) {
              dirty = true;
              return draw.get(name).apply(this, args);
            };
          const begin = performance.now();
          function sample() {
            if (dirty) frames++;
            dirty = false;
            const elapsed = performance.now() - begin;
            if (elapsed < 4800) return requestAnimationFrame(sample);
            for (const name of methods) gl[name] = draw.get(name);
            resolve({
              width: gl.drawingBufferWidth,
              height: gl.drawingBufferHeight,
              frames,
              elapsed,
              fps: (frames * 1000) / elapsed,
              overflow: document.documentElement.scrollWidth > innerWidth,
              renderer: gl.getParameter(
                gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ??
                  gl.RENDERER,
              ),
            });
          }
          requestAnimationFrame(sample);
        }),
    );
    if (run === 'mobile' || run === 'preview') {
      const x = mobile ? 190 : 600,
        y = 400;
      await p.mouse.move(x, y);
      await p.mouse.down();
      const start = Date.now();
      while (Date.now() - start < 4900)
        await p.mouse.move(
          x + 70 * Math.sin((Date.now() - start) / 490),
          y + 30 * Math.cos((Date.now() - start) / 460),
        );
      await p.mouse.up();
      await btn('시선 정면으로').click();
    }
    data.frames = await measure;
    save();
  };
  let cdp,
    frames = [];
  try {
    if (run === 'preview' || mobile) {
      await go('');
      await p.locator('.landing-copy').waitFor();
      await wait(1200);
      await snap(run + '-home');
      await go('flight');
      await btn('항공기 미리보기').click();
      await ready('exterior');
      await snap(run + '-aircraft');
      await btn('객실 단면 보기').click();
      await ready('cutaway');
      await snap(run + '-cutaway');
      await btn('좌석 확대').click();
      await ready('cutaway');
      await snap(run + '-zoom');
      await btn('전체 기체 보기').click();
      await ready('cutaway');
      if (!mobile) {
        const r = await p.locator('.boarding-canvas canvas').boundingBox();
        await p.mouse.move(r.x + r.width * 0.641, r.y + r.height * 0.438);
        if (await p.locator('.seat-pin').isVisible()) await snap('verified-hover');
      }
      for (const id of mobile ? ['03A'] : ['01A', '03A', '06A']) {
        await pick(id);
        await snap(run + '-' + id);
        if (id === '01A' || mobile) {
          await p.locator('.personal summary').click();
          for (const name of [/테이블 펼치기/, /독서등/]) await btn(name).click();
          await btn('책상 보기').click();
          await wait(850);
          await snap(run + '-desk');
          await btn('창밖 보기').click();
          await btn(/가리개 내리기/).click();
          await wait(800);
          await snap(run + '-shade');
          await btn(/가리개 내리기/).click();
          await btn(/개인 화면/).click();
          await btn(/개인 화면/).click();
          await p.locator('.personal summary').click();
          if (!mobile) {
            await drag(650, 400, -180, 120);
            await snap('look-right-up');
            await p.mouse.click(611, 378);
            await ready('seated');
            assert(p.url().includes('01A'));
            await btn('시선 정면으로').click();
          }
          await metrics();
        }
      }
    } else {
      await go('auth');
      await btn('회원가입').click();
      const tag = randomUUID().slice(0, 10),
        pw = randomUUID();
      await p.locator('input[autocomplete=nickname]').fill('QA' + tag);
      await p.locator('input[type=email]').fill(tag + '@example.test');
      await p.locator('input[type=password]').first().fill(pw);
      await p.locator('input[type=password]').last().fill(pw);
      await btn('가입하기').click();
      await btn('저장했어요').click();
      await p.waitForURL(base + '#/');
      const routes = await (await p.request.get(base + 'api/v1/routes?origin=ICN')).json();
      const route = routes.find((r) => r.arrivalAirport === 'LAX');
      await go('flight');
      await p.getByLabel('공부 시간 (분)').fill(String(route.durationMinutes));
      await p.locator('input[type=search]').fill('LAX');
      const dest = btn(/ICN → LAX/).first();
      await dest.waitFor();
      if (run !== 'phases' && process.env.STUDIO_SKIP_RECORDING !== '1') {
        const folder = path.join(out, 'frames-' + Date.now());
        fs.mkdirSync(folder);
        data.recording = path.basename(folder);
        cdp = await ctx.newCDPSession(p);
        cdp.on('Page.screencastFrame', (f) => {
          void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
          const file = String(frames.length).padStart(6, '0') + '.jpg';
          fs.writeFileSync(path.join(folder, file), Buffer.from(f.data, 'base64'));
          frames.push([file, f.metadata.timestamp]);
        });
        await cdp.send('Page.startScreencast', {
          format: 'jpeg',
          quality: 76,
          maxWidth: 1280,
          maxHeight: 800,
          everyNthFrame: 2,
        });
      }
      await snap('destination');
      await dest.click();
      await ready('exterior');
      await snap('aircraft');
      await btn('객실 단면 보기').click();
      await ready('cutaway');
      await snap('cutaway');
      let hit = false;
      const box = await p.locator('.boarding-canvas canvas').boundingBox();
      for (const [u, v] of [
        [0.641, 0.438],
        [0.641, 0.451],
        [0.639, 0.427],
        [0.622, 0.445],
        [0.6, 0.445],
      ]) {
        const x = box.x + box.width * u,
          y = box.y + box.height * v;
        await p.mouse.move(x, y);
        await wait(170);
        if (await p.locator('.seat-pin').isVisible()) {
          data.hover = await p.locator('.seat-pin').innerText();
          await snap('hover');
          await p.mouse.click(x, y);
          await ready('seated');
          hit = true;
          break;
        }
      }
      if (!hit) await pick('01A');
      await snap('seat');
      await drag(620, 400, -100, 55);
      await btn('시선 정면으로').click();
      await btn(/좌석 확정/).click();
      const line = p.locator('.tear-track');
      await line.waitFor();
      await snap('ticket');
      const r = await line.boundingBox();
      await p.mouse.move(r.x + r.width / 2, r.y + 22);
      await p.mouse.down();
      await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 16 });
      await snap('tear');
      await p.mouse.move(r.x + r.width / 2, r.y + r.height - 20, { steps: 18 });
      await wait(240);
      await p.mouse.up();
      const video = p.locator('.air-player video');
      await video.waitFor({ state: 'attached' });
      await video.waitFor();
      await p.waitForFunction(
        () => {
          const v = document.querySelector('.air-player video');
          return v && v.currentTime > 0 && v.videoWidth > 0;
        },
        null,
        { timeout: 120000 },
      );
      data.playback = await video.evaluate((v) => ({
        time: v.currentTime,
        width: v.videoWidth,
        height: v.videoHeight,
      }));
      await wait(1300);
      await snap('departure');
      if (run === 'phases') {
        // Real playback, no seeking. Observe a complete cruise cycle even when the first sample is mid-clip.
        await p.waitForFunction(
          () =>
            document
              .querySelector('.air-player video')
              ?.currentSrc.toLowerCase()
              .includes('cruise') || document.querySelector('.air-id')?.innerText.includes('순항'),
          null,
          { timeout: 150000 },
        );
        data.loop = await p.evaluate(
          () =>
            new Promise((resolve) => {
              let high = 0,
                wrap = 0,
                begin = performance.now(),
                moving = 0,
                last = -1,
                ended = 0;
              let stats = {};
              const finish = () => {
                clearInterval(id);
                document.removeEventListener('ended', onEnd, true);
                resolve(stats);
              };
              const onEnd = (e) => {
                if (e.target.matches?.('.air-player video')) ended++;
              };
              document.addEventListener('ended', onEnd, true);
              const id = setInterval(() => {
                const v = document.querySelector('.air-player video');
                if (!v) return;
                const t = v.currentTime;
                if (t > last) moving++;
                high = Math.max(high, t);
                if (t + 5 < last && high > v.duration - 5) wrap++;
                const played = Array.from({ length: v.played.length }, (_, i) => [
                  v.played.start(i),
                  v.played.end(i),
                ]);
                const full = played.some(([a, b]) => a < 0.15 && b > v.duration - 0.35);
                stats = {
                  duration: v.duration,
                  high,
                  wrap,
                  moving,
                  ended,
                  played,
                  full,
                  time: t,
                  paused: v.paused,
                  wallSeconds: (performance.now() - begin) / 1000,
                  rate: v.playbackRate,
                };
                if ((full && wrap >= 1 && t > 0.25 && t < 12) || stats.wallSeconds > 245) finish();
                last = t;
              }, 120);
            }),
        );
        save();
      }
      await btn('영상 설정').click();
      await p.locator('.air-settings select').first().selectOption('cabin');
      await ready('seated');
      if (await p.locator('.air-settings select').first().isVisible())
        await btn('영상 설정').click();
      const marker = () =>
        p
          .locator('.air-atlas [data-progress]')
          .first()
          .evaluate((el) => [+el.dataset.progress, +el.dataset.x, +el.dataset.y]);
      data.mapStart = await marker();
      await snap('in-flight');
      await metrics();
      await btn('개인 환경음').click();
      const mixer = p.locator('.air-mix-panel');
      const channels = mixer.locator('input[type=checkbox]');
      data.channels = await channels.count();
      assert.equal(data.channels, 8);
      await channels.first().check();
      const master = mixer.locator('input[type=range]').first();
      await master.focus();
      await master.press('ArrowLeft');
      data.master = await master.inputValue();
      const sound = mixer.locator('button[aria-pressed]').first();
      if ((await sound.getAttribute('aria-pressed')) === 'false') await sound.click();
      await wait(800);
      data.soundEnabled = await sound.getAttribute('aria-pressed');
      await snap('mixer');
      await btn('개인 환경음').click();
      await btn('전체화면').click();
      await wait(450);
      data.fullscreen = await p.evaluate(() => !!document.fullscreenElement);
      await snap('fullscreen');
      await btn(/전체화면 종료|몰입 모드 종료/).click();
      await p.locator('.personal summary').click();
      await btn(/테이블 펼치기/).click();
      await btn(/독서등/).click();
      await p.locator('.personal summary').click();
      await wait(2800);
      await snap('study');
      await wait(9000);
      await snap('cruise');
      data.hud = await p.locator('.air-clock').textContent();
      data.mapEnd = await marker();
      save();
      assert(data.mapEnd[0] > data.mapStart[0] && data.mapEnd[1] !== data.mapStart[1]);
      if (run === 'phases') {
        // Alter only this page's GET response. The real journey and stored schedule remain unchanged.
        const end = Date.now() + 13000;
        await p.route('**/api/v1/journeys/*', async (r) => {
          if (r.request().method() !== 'GET') return r.continue();
          const response = await r.fetch(),
            j = await response.json();
          j.phase = 'LANDING';
          j.endsMs = end;
          j.serverNow = new Date().toISOString();
          await r.fulfill({ response, json: j });
        });
        await p.waitForFunction(
          () =>
            /접근|하강|착륙|접지|감속|도착/.test(
              document.querySelector('.air-phase')?.textContent || '',
            ),
          null,
          { timeout: 40000 },
        );
        await snap('landing-fixture');
        data.simulatedLanding = await p.locator('.air-data').innerText();
      }
    }
    if (run === 'phases') assert(data.loop?.full && data.loop.wrap > 0, 'Full loop not observed');
    assert.deepEqual(data.errors, []);
  } catch (e) {
    console.error(e.message.slice(0, 600));
    await p
      .screenshot({ path: path.join(out, run + '-failure.jpg'), timeout: 15000 })
      .catch(() => {});
    process.exitCode = 1;
  } finally {
    if (cdp) {
      await cdp.send('Page.stopScreencast').catch(() => {});
      fs.writeFileSync(path.join(out, data.recording, 'frames.json'), JSON.stringify(frames));
    }
    save();
    await browser.close({ reason: 'QA complete' });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
