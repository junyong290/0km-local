const { chromium } = require('playwright-core');
const path = require('node:path'),
  fs = require('node:fs');
const out = path.resolve(__dirname, '../evidence/v51/camera/lifecycle.json'),
  origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386';
(async () => {
  const browser = await chromium.launch({
    channel: process.env.ZERO_BROWSER_CHANNEL || 'chrome',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }),
    c = await page.context().newCDPSession(page),
    report = { passes: [], errors: [] };
  page.on('pageerror', (e) => report.errors.push(e.message));
  try {
    await page.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window),
        cancel = window.cancelAnimationFrame.bind(window),
        ids = new Set();
      window.requestAnimationFrame = (callback) => {
        const id = raf((time) => {
          ids.delete(id);
          callback(time);
        });
        ids.add(id);
        return id;
      };
      window.cancelAnimationFrame = (id) => {
        ids.delete(id);
        cancel(id);
      };
      window.__pendingAnimationFrames = () => ids.size;
    });
    await c.send('Performance.enable');
    await page.goto(origin + '/#/flight');
    for (let n = 0; n < 10; n++) {
      await page.getByRole('button', { name: /기체·좌석 미리보기/ }).click();
      if (n === 0) {
        await page.waitForFunction(
          () =>
            !!document.querySelector('.model-frame[data-model="aircraft-exterior"] canvas') &&
            !document.querySelector('.model-frame small'),
        );
        await page.screenshot({ path: path.join(path.dirname(out), 'after-exterior.png') });
      }
      await page.getByRole('button', { name: '객실 단면 보기' }).click();
      if (n === 0) {
        await page.waitForFunction(
          () =>
            !!document.querySelector('.model-frame[data-model="aircraft-cabin"] canvas') &&
            !document.querySelector('.model-frame small'),
        );
        await page.screenshot({ path: path.join(path.dirname(out), 'after-cabin-overview.png') });
      }
      await page.getByRole('button', { name: '05A', exact: true }).click();
      await page.getByRole('button', { name: '시선 정면으로' }).waitFor();
      await page.getByRole('button', { name: '05A 좌석 확정' }).click();
      await page.locator('.tear-track').waitFor();
      await page.goto(origin + '/#/rooms/hangang-sunset?preview=1');
      await page.waitForFunction(
        () =>
          !!document.querySelector('.viewport canvas') && !document.querySelector('.room-loading'),
      );
      await page.getByRole('button', { name: '공간 나가기' }).click();
      await page.waitForURL('**/#/spaces/hangang-sunset');
      await page.goto(origin + '/#/flight');
      await page.waitForFunction(
        () =>
          !!document.querySelector('.model-frame canvas') &&
          !document.querySelector('.model-frame small'),
      );
      await c.send('HeapProfiler.collectGarbage');
      const metrics = Object.fromEntries(
        (await c.send('Performance.getMetrics')).metrics.map((v) => [v.name, v.value]),
      );
      const scope = await c.send('Runtime.evaluate', {
        expression: 'window',
        objectGroup: 'lifecycle-sample',
      });
      const listeners = await c.send('DOMDebugger.getEventListeners', {
        objectId: scope.result.objectId,
        depth: 1,
        pierce: false,
      });
      report.passes.push({
        iteration: n + 1,
        documents: metrics.Documents,
        heapBytes: metrics.JSHeapUsedSize,
        domNodes: metrics.Nodes,
        jsListeners: metrics.JSEventListeners,
        windowListeners: listeners.listeners.length,
        canvases: await page.locator('canvas').count(),
        pendingRaf: await page.evaluate(() => window.__pendingAnimationFrames()),
        playingVideos: await page
          .locator('video')
          .evaluateAll((nodes) => nodes.filter((v) => !v.paused && !v.ended).length),
      });
      await c.send('Runtime.releaseObjectGroup', { objectGroup: 'lifecycle-sample' });
    }
  } catch (error) {
    report.failure = String(error);
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(out, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
