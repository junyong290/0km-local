const fs = require('fs'),
  P = require('path'),
  { chromium } = require('playwright-core'),
  out = P.resolve(process.argv[3] || '../rpg-review') + '/',
  tag = process.argv[2] || 'sample';
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ channel: 'chrome', timeout: 120000 });
  try {
    const p = await b.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    p.setDefaultTimeout(90000);
    const base = (process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18388') + '/#/';
    const result = {};
    await p.goto(base + 'explore');
    await p.locator('.mainnav').waitFor({ state: 'attached' });
    result.nav = [];
    for (const width of [1280, 1024, 768, 390, 320]) {
      await p.setViewportSize({ width, height: 800 });
      await p.waitForTimeout(330);
      result.nav.push(
        await p.evaluate(() => {
          let n = document.querySelector('.mainnav');
          return [
            innerWidth,
            n.clientWidth,
            n.scrollWidth,
            n.clientHeight,
            n.scrollHeight,
            document.documentElement.scrollWidth,
            getComputedStyle(n).overflow,
          ];
        }),
      );
      await p.screenshot({ path: out + tag + width + '.jpg', quality: 87 });
    }
    await p.setViewportSize({ width: 1280, height: 800 });
    await p.goto(base + 'rooms/hangang-sunset?preview=1');
    await p.waitForSelector('.viewport canvas');
    await p.waitForSelector('.room-loading', { state: 'hidden' });
    await p.waitForTimeout(2400);
    result.gpu = await p.evaluate(() => {
      let c = document.querySelector('canvas'),
        g = c.getContext('webgl2');
      return [
        c.width,
        c.height,
        g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
        document.querySelector('[aria-label="그림자 품질"]').ariaPressed,
      ];
    });
    let cdp = await p.context().newCDPSession(p);
    await cdp.send('Performance.enable');
    let m = async () =>
      Object.fromEntries(
        (await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]),
      );
    let a = await m();
    let frames = p.evaluate(
      () =>
        new Promise((resolve) => {
          let t = [];
          function f(n) {
            t.push(n);
            if (n - t[0] < 8500) requestAnimationFrame(f);
            else resolve(t);
          }
          requestAnimationFrame(f);
        }),
    );
    for (let k of ['w', 's', 'w', 's', 'w', 's', 'w', 's']) {
      await p.keyboard.down(k);
      await p.waitForTimeout(930);
      await p.keyboard.up(k);
    }
    let t = await frames,
      z = await m(),
      d = t
        .slice(1)
        .map((x, i) => x - t[i])
        .sort((a, b) => a - b);
    Object.assign(result, {
      fps: (d.length * 1000) / (t.at(-1) - t[0]),
      median: d[Math.floor(d.length * 0.5)],
      p95: d[Math.floor(d.length * 0.95)],
      p99: d[Math.floor(d.length * 0.99)],
      mainThread: (z.TaskDuration - a.TaskDuration) / (z.Timestamp - a.Timestamp),
      heapMB: z.JSHeapUsedSize / 1048576,
      freeMB: require('os').freemem() / 1048576,
    });
    console.log(result);
    fs.writeFileSync(out + tag + '.json', JSON.stringify(result, null, 2));
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
