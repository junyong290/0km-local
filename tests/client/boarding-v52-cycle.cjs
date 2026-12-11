const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');
const out = path.resolve(__dirname, '../evidence/v52/flight/cycles.json');
const origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386';

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 820 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const result = { origin, passes: [], errors: [] };
  let catalogSize = 0;
  page.on('pageerror', (e) => result.errors.push(e.message));
  await cdp.send('Performance.enable');
  const measures = async () => {
    // Wait for the same catalog DOM. Each published route contributes its own button/listener.
    await page.waitForFunction(
      (size) => document.querySelectorAll('.destination-board li').length === size,
      catalogSize,
    );
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    await cdp.send('HeapProfiler.collectGarbage');
    const { metrics } = await cdp.send('Performance.getMetrics');
    const metric = (name) => metrics.find((m) => m.name === name)?.value;
    return {
      listeners: metric('JSEventListeners'),
      domNodes: metric('Nodes'),
      heap: metric('JSHeapUsedSize'),
      documents: metric('Documents'),
      canvases: await page.locator('canvas').count(),
      videos: await page.locator('video').count(),
    };
  };
  // Locator.waitFor does not retain detached Three/Vue host elements in the CDP object store.
  const stage = (mode) =>
    page
      .locator('[data-camera-mode="' + mode + '"]:not(:has(.boarding-status))')
      .waitFor({ timeout: 60000 });
  try {
    await page.goto(origin + '/#/flight');
    await page.getByRole('button', { name: '항공기 미리보기' }).waitFor();
    catalogSize = await page.evaluate(
      async () => (await (await fetch('/api/v1/routes')).json()).length,
    );
    if (!catalogSize) throw Error('Live catalog is empty');
    result.catalogSize = catalogSize;
    result.before = await measures();
    for (let pass = 1; pass <= 5; pass++) {
      await page.getByRole('button', { name: '항공기 미리보기' }).click();
      await stage('exterior');
      await page
        .getByRole('button', { name: pass === 3 ? '18석 시제품 둘러보기' : '객실 단면 보기' })
        .click();
      await stage('cutaway');
      await page.getByRole('button', { name: '좌석표', exact: true }).click();
      const buttons = await page.locator('.plane-seats button').count();
      if (buttons !== (pass === 3 ? 18 : 72)) throw Error('Wrong physical layout ' + buttons);
      await page.getByRole('button', { name: '02A', exact: true }).click();
      await stage('seated');
      if (pass === 2) {
        await page.getByRole('button', { name: '시선 설정', exact: true }).click();
        const x = page.locator('.look-settings input[type=checkbox]').first();
        await x.uncheck();
        const speed = page.locator('.look-settings input[type=range]');
        await speed.focus();
        await page.keyboard.press('ArrowRight');
        const expected = await speed.inputValue();
        await page.reload();
        await stage('seated');
        await page.getByRole('button', { name: '시선 설정', exact: true }).click();
        if ((await x.isChecked()) || (await speed.inputValue()) !== expected)
          throw Error('Per-user settings lost after reload');
        await x.check();
        result.lookSettings = { persisted: true, sensitivity: expected };
        await page.getByRole('button', { name: '시선 설정 닫기' }).click();
      }
      await page.getByRole('button', { name: /좌석 확정/ }).click();
      await page.locator('.tear-track').waitFor();
      await page.goBack();
      await stage('seated');
      await page.goForward();
      await page.locator('.tear-track').waitFor();
      if (pass === 1) {
        await page.reload();
        await page.locator('.tear-track').waitFor({ timeout: 60000 });
      }
      await page.getByRole('button', { name: '노선 목록' }).click();
      await page.getByRole('button', { name: '항공기 미리보기' }).waitFor();
      const row = { pass, buttons, ...(await measures()) };
      result.passes.push(row);
      if (row.canvases || row.videos) throw Error('Unmount kept media resources in DOM');
    }
    const delta = result.passes.at(-1).listeners - result.passes[1].listeners;
    const heapGrowth = result.passes.at(-1).heap - result.passes[1].heap;
    result.steadyState = { listenerDelta: delta, heapDeltaBytes: heapGrowth };
    if (delta > 8 || heapGrowth > 20000000) throw Error('Resource growth after warm-up');
  } catch (e) {
    result.failure = String(e);
    result.url = page.url();
    result.screen = await page
      .locator('body')
      .innerText()
      .catch(() => null);
    process.exitCode = 1;
  } finally {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
