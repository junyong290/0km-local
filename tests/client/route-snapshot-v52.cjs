const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');

module.exports = async function checkHistoricalRoute(page, journeyId, out) {
  const actual = await page.evaluate(
    async (id) => (await fetch('/api/v1/journeys/' + id)).json(),
    journeyId,
  );
  assert.ok(actual.routeSnapshot?.arrivalAirportInfo?.latitude);
  const key = 'zero-qa-route-catalog-fixture';
  const result = {
    tripId: actual.id,
    flight: actual.routeSnapshot.flightNumber,
    routeId: actual.routeSnapshot.id,
    routeVersion: actual.routeSnapshot.routeVersion,
    durationMs: actual.endsMs - actual.startedMs,
    scope:
      'Real authenticated journey and saved route. Only browser GET responses supply an empty current catalog and, for the second proof, an ARRIVED response. Server clocks and rows are never edited.',
  };
  const arrival = actual.routeSnapshot.arrivalAirport;
  const map = page.getByRole('img', { name: 'ICN에서 ' + arrival + '까지의 대권 예상 경로' });
  await page.addInitScript(
    ({ key, actual }) => {
      const native = window.fetch.bind(window);
      window.__snapshotNativeFetch = native;
      window.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input), location.href);
        const phase = sessionStorage.getItem(key),
          method = init?.method || 'GET';
        const json = (value) =>
          new Response(JSON.stringify(value), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        if (phase && method === 'GET' && url.origin === location.origin) {
          if (url.pathname === '/api/v1/routes') return json([]);
          if (phase === 'arrived' && url.pathname === '/api/v1/me/active-state') {
            const state = await (await native(input, init)).json();
            return json({ ...state, journey: null, draft: null });
          }
          if (phase === 'arrived' && url.pathname === '/api/v1/journeys/' + actual.id) {
            const end = Date.now() - 1000;
            return json({
              ...actual,
              state: 'ARRIVED',
              phase: 'ARRIVED',
              serverNow: new Date().toISOString(),
              startedMs: end - (actual.endsMs - actual.startedMs),
              endsMs: end,
            });
          }
        }
        return native(input, init);
      };
    },
    { key, actual },
  );
  try {
    await page.evaluate((k) => sessionStorage.setItem(k, 'expired'), key);
    await page.reload();
    await map.waitFor();
    await page.locator('.air-player').waitFor();
    result.recoveredWithoutPublishedRoute = true;
    await page.screenshot({ path: path.join(out, 'expired-route-reconnected.png') });
    await page.evaluate((k) => sessionStorage.setItem(k, 'arrived'), key);
    await page.reload();
    await page.getByRole('heading', { name: '도착 라운지' }).waitFor();
    await map.waitFor();
    const marker = map.locator('g[data-progress]');
    assert.equal(await marker.getAttribute('data-progress'), '1');
    assert.match(
      await page.locator('.arrival-route').innerText(),
      new RegExp(actual.routeSnapshot.flightNumber),
    );
    await page.getByText('이 목적지에는 아직 연결된 공부 공간이 없습니다.').waitFor();
    await page.getByRole('link', { name: '집중 계속' }).waitFor();
    result.arrivalMarker = await marker.evaluate((n) => ({
      x: n.dataset.x,
      y: n.dataset.y,
      progress: n.dataset.progress,
    }));
    result.visibleLinks = await page.locator('.surface a').allTextContents();
    assert.ok(
      result.visibleLinks.includes('집중 계속') && result.visibleLinks.includes('다른 공간 탐색'),
    );
    await page.screenshot({ path: path.join(out, 'expired-route-arrived.png') });
    await page.getByRole('button', { name: '새 비행 찾기' }).click();
    await page.getByRole('heading', { name: '다음 목적지' }).waitFor();
  } finally {
    await page.evaluate((k) => {
      sessionStorage.removeItem(k);
      if (window.__snapshotNativeFetch) window.fetch = window.__snapshotNativeFetch;
    }, key);
    fs.writeFileSync(path.join(out, 'route-snapshot.json'), JSON.stringify(result, null, 2));
  }
};
