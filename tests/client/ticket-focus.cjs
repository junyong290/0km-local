const { chromium } = require('playwright-core');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

async function command(page, endpoint, method = 'GET', body) {
  return page.evaluate(
    async ({ endpoint, method, body }) => {
      const csrf = (await (await fetch('/api/v1/auth/csrf')).json()).token;
      const response = await fetch('/api/v1' + endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-TOKEN': csrf,
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await response.json();
      if (!response.ok) throw Error(String(response.status) + ' ' + data.code);
      return data;
    },
    { endpoint, method, body },
  );
}

(async () => {
  const browser = await chromium.launch({
    channel: process.env.ZERO_BROWSER_CHANNEL || 'chrome',
    ...(process.env.ZERO_BROWSER_PATH ? { executablePath: process.env.ZERO_BROWSER_PATH } : {}),
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1120, height: 760 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage(),
    second = await context.newPage();
  const origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386';
  const report = { startedAt: new Date().toISOString(), boardResponses: [], checks: [] };
  page.on('response', (r) => {
    if (r.url().endsWith('/board-and-start')) report.boardResponses.push(r.status());
  });
  const assertPlan = async (step) => {
    await page.getByRole('heading', {name:'02F 탑승권'}).waitFor({timeout: 60000});
    const d = (await command(second,'/me/active-state')).draft;
    const panel = await page.locator('.flight-panel').innerText();
    if (d?.targetMinutes !== 35 || d?.plannedBreakMinutes !== 8 || !d?.destinationSpaceId || !/35\s*분/.test(panel) || !/8\s*분/.test(panel))
      throw Error(step+' '+JSON.stringify({target:d?.targetMinutes,plannedBreak:d?.plannedBreakMinutes,preferred:d?.destinationSpaceId,panel}));
  };
  try {
    await second.goto(origin);
    const suffix = Date.now().toString(36);
    await command(second, '/auth/signup', 'POST', {
      email: 'ticket-' + suffix + '@example.invalid',
      nickname: '티켓' + suffix,
      password: crypto.randomBytes(18).toString('hex'),
    });
    await page.goto(origin + '/#/flight');
    await page.getByRole('button', { name: /ICN → CDG/ }).click();
    await page.getByLabel('목표 집중 시간 (분)').fill('35');
    await page.getByLabel('예정 휴식 시간 (분)').fill('8');
    await page.getByLabel('도착 후 선호 공간').selectOption({ index: 1 });
    await page.getByRole('button', { name: '객실 단면 보기' }).click();
    await page.getByRole('button', { name: '02F', exact: true }).click();
    await page.getByRole('button', { name: '02F 좌석 확정' }).click();
    await assertPlan('issued');
    await page.reload();
    await assertPlan('reloaded');
    const planned = (await command(second, '/me/active-state')).draft;
    if (
      planned.targetMinutes !== 35 ||
      planned.plannedBreakMinutes !== 8 ||
      !planned.destinationSpaceId
    )
      throw Error('Travel plan did not survive reload');
    report.checks.push({
      check: 'edited travel plan restored from issued ticket',
      targetMinutes: planned.targetMinutes,
      plannedBreakMinutes: planned.plannedBreakMinutes,
      destinationSpaceId: planned.destinationSpaceId,
    });
    await page
      .getByText('절취하면 비행과 새 집중 세션을 함께 시작합니다.', { exact: true })
      .waitFor();
    const focus = await command(second, '/focus-sessions', 'POST', {
      timezone: 'Asia/Seoul',
      targetMinutes: 25,
    });
    await page.getByRole('button', { name: '탑승권 절취 · 출발' }).click();
    await page.getByRole('button', { name: '현재 상태 확인 · 탑승권 다시 발행' }).waitFor();
    const conflict = await command(second, '/me/active-state');
    if (conflict.journey || !report.boardResponses.includes(409))
      throw Error('Expected conflict without journey');
    report.checks.push({
      check: 'focus started in second tab invalidates START_NEW boarding',
      journey: conflict.journey,
      focusId: conflict.focus.id,
    });
    await command(second, '/focus-sessions/' + focus.id + '/pause', 'POST', {
      expectedVersion: focus.version,
    });
    await page.getByRole('button', { name: '현재 상태 확인 · 탑승권 다시 발행' }).click();
    await page
      .getByText('절취하면 비행이 출발합니다. 기존 집중의 일시정지 상태를 유지합니다.', {
        exact: true,
      })
      .waitFor();
    await page.getByRole('button', { name: '탑승권 절취 · 출발' }).click();
    await page.locator('.air-player').waitFor();
    const started = await command(second, '/me/active-state');
    if (!started.journey?.id || started.focus.id !== focus.id || started.focus.state !== 'PAUSED')
      throw Error('Expected original paused session');
    report.checks.push({
      check: 'reissued ticket preserves paused focus on departure',
      journeyId: started.journey.id,
      focusId: focus.id,
      state: started.focus.state,
    });
    await command(second, '/journeys/' + started.journey.id + '/cancel', 'POST', {
      expectedVersion: started.journey.version,
    });
    await command(second, '/focus-sessions/' + focus.id + '/end', 'POST', {
      expectedVersion: started.focus.version,
    });
  } catch (error) {
    report.failure = String(error);
    report.screen = await page.locator('body').innerText().catch(() => null);
    process.exitCode = 1;
  } finally {
    report.finishedAt = new Date().toISOString();
    fs.writeFileSync(
      path.resolve(__dirname, '../evidence/client/ticket-focus.json'),
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report));
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
