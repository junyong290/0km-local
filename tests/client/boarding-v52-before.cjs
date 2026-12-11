const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright-core');
const out = path.resolve(__dirname, '../evidence/v52/flight');
const origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386';
fs.mkdirSync(out, { recursive: true });
const sample = async (page) =>
  page.evaluate(async () => {
    const canvas = document.querySelector('.model-frame canvas'),
      gl = canvas.getContext('webgl2'),
      info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null;
    const frames = [],
      begin = performance.now();
    let last = begin;
    await new Promise((done) =>
      requestAnimationFrame(function step(time) {
        if (time > last) frames.push(time - last);
        last = time;
        if (time - begin < 3500) requestAnimationFrame(step);
        else done();
      }),
    );
    frames.sort((a, b) => a - b);
    return {
      renderer,
      frames: frames.length,
      elapsedMs: last - begin,
      meanFps: (1000 * frames.length) / (last - begin),
      p95Ms: frames[Math.floor(frames.length * 0.95)],
      p99Ms: frames[Math.floor(frames.length * 0.99)],
      longestMs: frames.at(-1),
      over50: frames.filter((f) => f > 50).length,
      heapBytes: performance.memory?.usedJSHeapSize,
      canvases: document.querySelectorAll('canvas').length,
      canvasRect: JSON.stringify(canvas.getBoundingClientRect()),
    };
  });
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  const proof = { origin, started: new Date().toISOString(), glbs: {}, stages: [], errors: [] },
    requests = [];
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (u.pathname.endsWith('.glb'))
      requests.push(
        r.body().then((bytes) => {
          proof.glbs[u.pathname] = {
            bytes: bytes.length,
            sha256: createHash('sha256').update(bytes).digest('hex'),
          };
        }),
      );
  });
  page.on('pageerror', (e) => proof.errors.push(e.message));
  try {
    await page.goto(origin + '/#/flight');
    await page.getByRole('button', { name: /기체·좌석 미리보기/ }).click();
    const ready = () =>
      page.waitForFunction(
        () =>
          !!document.querySelector('.model-frame canvas') &&
          !document.querySelector('.model-frame small'),
      );
    const shot = async (name) => {
      await ready();
      await page.screenshot({ path: path.join(out, 'before-' + name + '.png') });
      proof.stages.push({ stage: name, ...(await sample(page)) });
    };
    await shot('exterior');
    await page.getByRole('button', { name: '객실 단면 보기' }).click();
    await shot('cutaway');
    await page.getByRole('button', { name: '06C', exact: true }).click();
    await page.getByRole('button', { name: '시선 정면으로' }).waitFor();
    await shot('seated');
    await page.getByRole('button', { name: '06C 좌석 확정' }).click();
    await page.locator('.tear-track').waitFor();
    await shot('ticket');
    proof.controls = {
      visibleSeatButtons: await page.locator('.plane-seats button:visible').count(),
      ticketCanvases: await page.locator('canvas').count(),
    };
  } catch (e) {
    proof.failure = String(e);
    process.exitCode = 1;
  } finally {
    await Promise.allSettled(requests);
    proof.finished = new Date().toISOString();
    fs.writeFileSync(path.join(out, 'before.json'), JSON.stringify(proof, null, 2));
    console.log(JSON.stringify(proof));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
