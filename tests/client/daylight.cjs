// Run against Studio Vite. Same camera, pixel dimensions and simulated cues on each revision.
const { chromium } = require('playwright-core'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const label = process.argv[2] || 'after',
  mobile = process.argv.includes('--mobile'),
  old = process.argv.includes('--baseline');
const out = path.resolve(__dirname, '../../server/.runtime/check/evidence/daylight', label);
fs.mkdirSync(out, { recursive: true });
async function run() {
  const browser = await chromium.launch({ channel: 'chrome', timeout: 150000 });
  try {
    const width = mobile ? 390 : 1216,
      height = mobile ? 660 : 665;
    const p = await browser.newPage({
      viewport: { width, height },
      hasTouch: mobile,
      deviceScaleFactor: 1,
    });
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text().slice(0, 500));
    });
    p.setDefaultTimeout(150000);
    if (old)
      await p.route(/\/src\/boardingScene.ts(\?|$)/, async (r) => {
        const response = await r.fetch();
        let body = await response.text();
        assert(body.includes('renderer.getPixelRatio() > 0.58'));
        await r.fulfill({
          response,
          body: body.replace('renderer.getPixelRatio() > 0.58', 'false'),
        });
      });
    await p.goto(process.env.STUDIO_URL || 'http://127.0.0.1:18388/#/');
    await p.locator('.landing-copy').waitFor();
    const config = await p.evaluate(async () => {
      const { makeBoardingScene } = await import('/src/boardingScene.ts'),
        { instrument } = await import('/src/flightCues.ts');
      document.querySelectorAll('video').forEach((v) => v.pause());
      const host = document.createElement('div');
      host.style.cssText = 'position:fixed;inset:0;z-index:9999;background:white';
      document.body.append(host);
      let err = '';
      const noop = () => {},
        s = makeBoardingScene(host, {
          status: (t) => (err = t),
          mode: noop,
          pick: noop,
          hover: noop,
          tear: noop,
        });
      await s.setAsset('aircraft-cabin-studio');
      if (err) throw Error(err);
      const c = host.querySelector('canvas'),
        gl = c.getContext('webgl2'),
        ext = gl.getExtension('WEBGL_debug_renderer_info');
      window.setup = (id, phase, t, controls = {}, side = true) => {
        s.chooseView({ view: 'seated', seat: id }, false);
        if (side) s.face(true);
        const g = instrument(phase, t, phase === 'LANDING' ? 125 : 23);
        s.setPhase(phase);
        window.tick = (n) =>
          s.configure(
            { tray: false, lamp: false, shade: false, display: true, ...controls },
            { ...g, route: 'ICN → LAX', focus: 180 + n },
          );
        tick(0);
      };
      let calls = 0;
      for (const key of [
        'drawElements',
        'drawArrays',
        'drawElementsInstanced',
        'drawArraysInstanced',
      ]) {
        const fn = gl[key].bind(gl);
        gl[key] = (...args) => {
          calls++;
          return fn(...args);
        };
      }
      window.measure = (seconds) =>
        new Promise((resolve) => {
          let frames = [],
            draws = 0,
            prev = 0,
            start = 0,
            sec = -1;
          function frame(t) {
            if (!start) {
              start = prev = t;
              calls = 0;
            }
            const dt = t - start,
              n = Math.floor(dt / 1000);
            if (n !== sec) {
              tick(n);
              sec = n;
            }
            if (calls) {
              draws += calls;
              frames.push(t - prev);
              prev = t;
              calls = 0;
            }
            c.dispatchEvent(
              new PointerEvent('pointermove', {
                pointerId: 1,
                pointerType: 'mouse',
                isPrimary: true,
                buttons: 1,
                clientX: 160 + 85 * (Math.cos(dt * 0.0017) - 1),
                clientY: 270 + 28 * Math.sin(dt * 0.002),
              }),
            );
            if (dt < seconds * 1000) return requestAnimationFrame(frame);
            frames.sort((a, b) => a - b);
            const count = frames.length;
            resolve({
              elapsedMs: dt,
              count,
              fps: (count * 1000) / dt,
              p50ms: frames[Math.floor(count * 0.5)],
              p95ms: frames[Math.floor(count * 0.95)],
              over25ms: frames.filter((f) => f > 25).length,
              drawsPerFrame: draws / count,
              width: gl.drawingBufferWidth,
              height: gl.drawingBufferHeight,
              lost: gl.isContextLost(),
            });
          }
          requestAnimationFrame(frame);
        });
      return { gpu: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL), ua: navigator.userAgent };
    });
    const results = { ...config, old, mobile, errors, tests: {} };
    const save = () =>
      fs.writeFileSync(path.join(out, 'metrics.json'), JSON.stringify(results, null, 2));
    for (const [name, args] of Object.entries({
      cruise: ['01A', 'CRUISE', 15],
      taxi: ['01A', 'DEPARTURE', 7],
      desk: ['01A', 'CRUISE', 15, { tray: true, lamp: true }, false],
      economy: ['06F', 'CRUISE', 15],
      shade: ['06F', 'CRUISE', 15, { shade: true }],
      landing: ['01A', 'LANDING', 13.75],
    })) {
      await p.evaluate((a) => window.setup(...a), args);
      await p.waitForTimeout(3200);
      await p.screenshot({ path: path.join(out, name + '.png') });
      if (['cruise', 'taxi', 'economy'].includes(name)) {
        await p.mouse.move(160, 270);
        await p.mouse.down();
        await p.waitForTimeout(400);
        const r = await p.evaluate(
          (n) => window.measure(n),
          Number(process.env.BENCH_SECONDS || 15),
        );
        await p.mouse.up();
        results.tests[name] = r;
        save();
        console.log(name, r);
        assert(r.count > 0 && !r.lost && r.width === width && r.height === height);
      }
    }
    save();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
