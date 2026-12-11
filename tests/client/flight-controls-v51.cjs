const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const host = "http://127.0.0.1:18386";
const resultDir = path.resolve(__dirname, "../evidence/v51/flight/controls");
fs.mkdirSync(resultDir, { recursive: true });
const out = fs.mkdtempSync(path.join(resultDir, "pending-"));
async function run() {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: [
      "--autoplay-policy=document-user-activation-required",
      "--enable-unsafe-swiftshader",
    ],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: out, size: { width: 800, height: 500 } },
  });
  const p = await context.newPage();
  p.setDefaultTimeout(50000);
  const log = { startedAt:new Date().toISOString(), browser: browser.version(), errors: [], cases: [], failedRequests: [] };
  p.on("requestfailed", r => {
    const target = new URL(r.url());
    if (target.origin === host && log.failedRequests.length < 30)
      log.failedRequests.push({ path:target.pathname, failure:r.failure()?.errorText });
  });
  let csrf;
  async function call(endpoint, method = "GET", data) {
    if (method !== "GET")
      csrf = (
        await (await context.request.get(host + "/api/v1/auth/csrf")).json()
      ).token;
    const r = await context.request.fetch(host + "/api/v1" + endpoint, {
      method,
      data,
      headers: csrf
        ? { "X-CSRF-TOKEN": csrf, "Idempotency-Key": crypto.randomUUID() }
        : {},
    });
    assert(r.ok(), endpoint + " " + r.status());
    return r.json();
  }
  const points = () =>
    p.locator(".air-player video").evaluate((v) => ({
      time: v.currentTime,
      rate: v.playbackRate,
      duration: v.duration,
      src: v.currentSrc,
      phase: v.dataset.assetId,
      paused: v.paused,
      ready: v.readyState,
      fit: getComputedStyle(v).objectFit,
      frame: [
        v.getBoundingClientRect().width,
        v.getBoundingClientRect().height,
      ],
      canvas: [v.parentElement.clientWidth, v.parentElement.clientHeight],
    }));
  const shot = (n) =>
    p.screenshot({
      path: path.join(out, n + ".jpg"),
      type: "jpeg",
      quality: 78,
    });
  const waitPlaying = () =>
    p.waitForFunction(
      () => {
        const v = document.querySelector(".air-player video");
        return v && !v.paused && v.readyState >= 2 && v.currentTime > 0.06;
      },
      null,
      { polling: 120, timeout: 65000 },
    );
  try {
    const member = await call("/auth/signup", "POST", {
      email: "probe-" + crypto.randomUUID() + "@example.invalid",
      nickname: "영상" + Date.now().toString(36),
      password: crypto.randomBytes(24).toString("hex"),
    });
    const route = (await call("/routes"))[0];
    const draft = await call("/trip-drafts", "POST", {
      routeId: route.id,
      routeVersion: route.routeVersion,
    });
    const d = "/trip-drafts/" + draft.id;
    const seat = await call(d + "/seat", "PUT", {
      draftVersion: 1,
      layoutVersion: "1.0.0",
      confirmedSeatId: "06C",
    });
    const ticket = await call(d + "/ticket", "POST", {
      draftVersion: seat.version,
    });
    const trip = await call(d + "/board-and-start", "POST", {
      draftVersion: ticket.version,
      ticketId: ticket.ticketId,
      focusMode: "START_NEW",
    });
    const start = (await call("/me/active-state")).focus;
    await p.addInitScript(
      ({ id }) => {
        if (!sessionStorage.getItem("zerokm-v51-flight-" + id))
          sessionStorage.setItem(
            "zerokm-v51-flight-" + id,
            JSON.stringify({
              phase: "DEPARTURE",
              asset: "departure",
              time: 0,
              volume: 0.65,
            }),
          );
        window.playerErrors = [];
        window.playerLifecycle = [];
        for (const e of [
          "loadstart",
          "playing",
          "pause",
          "waiting",
          "stalled",
          "ended",
          "error",
        ])
          document.addEventListener(
            e,
            ({ target: v }) => {
              if (v instanceof HTMLVideoElement)
                window.playerLifecycle.push({
                  event: e,
                  at: Date.now(),
                  src: v.currentSrc,
                  ready: v.readyState,
                  net: v.networkState,
                  error: v.error?.code || null,
                });
            },
            true,
          );
      },
      { id: trip.id },
    );
    // No user gesture in the origin before this navigation. Audible autoplay relies on Chrome's policy.
    await context.route(host + "/", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), "permissions-policy": "autoplay=()" },
      });
    });
    await p.goto(host + "/#/flight");
    await p.locator(".air-player").waitFor();
    const manual = p.getByRole("button", { name: "직접 재생" });
    let policy = "Chrome audible autoplay policy";
    if (
      !(await manual.waitFor({ timeout: 12000 }).then(
        () => true,
        () => false,
      ))
    ) {
      // The browser can grant a localhost origin media engagement. Exercise the rejection handler explicitly.
      policy =
        "Injected NotAllowedError before user activation; actual media playback after click";
      await p.addInitScript(() => {
        const original = HTMLMediaElement.prototype.play;
        let hasPointerInput = false;
        document.addEventListener(
          "pointerdown",
          () => {
            hasPointerInput = true;
          },
          { once: true, capture: true },
        );
        HTMLMediaElement.prototype.play = function () {
          if (this.matches(".air-player video") && !hasPointerInput)
            return Promise.reject(
              new DOMException("User activation required", "NotAllowedError"),
            );
          return original.call(this);
        };
      });
      await p.reload();
      await p.locator(".air-player").waitFor();
      await manual.waitFor();
    }
    await shot("01-autoplay-policy");
    await p.getByRole("button", { name: "직접 재생" }).click();
    await waitPlaying();
    log.cases.push({
      name: policy,
      passed: true,
    });
    await p.waitForFunction(
      () =>
        document.querySelector(".air-player video")?.dataset.assetId ===
        "cruise",
      null,
      { polling: 120, timeout: 70000 },
    );
    await waitPlaying();
    await p.getByRole("button", { name: "경로 지도" }).click();
    const pollUrl = host + "/api/v1/journeys/" + trip.id;
    await context.route(pollUrl, (route) => route.abort("failed"));
    await p
      .getByRole("alert")
      .filter({ hasText: "서버에 연결할 수 없습니다" })
      .waitFor();
    await context.unroute(pollUrl);
    await p
      .getByRole("alert")
      .filter({ hasText: "서버에 연결할 수 없습니다" })
      .waitFor({ state: "hidden" });
    assert.equal((await call("/me/active-state")).focus.id, start.id);
    log.cases.push({
      name: "transient journey polling failure cleared after successful resync",
      passed: true,
    });
    await shot("02-route-map");
    const old = await points();
    await p.getByRole("button", { name: "조작 숨기기" }).click();
    assert(await p.getByRole("button", { name: "조작 보이기" }).isVisible());
    await p.getByRole("button", { name: "조작 보이기" }).click();
    await p.getByRole("button", { name: "전체화면", exact: true }).click();
    await p.waitForFunction(() =>
      document.fullscreenElement?.contains(
        document.querySelector(".air-tools"),
      ),
    );
    const expanded = await points();
    await shot("03-simulation-hud");
    await p.getByRole("button", { name: "전체화면 종료" }).click();
    const back = await points();
    assert.equal(old.src, expanded.src);
    assert.equal(old.src, back.src);
    log.cases.push({
      name: "full screen common container",
      old,
      expanded,
      back,
    });
    await p.evaluate(() =>
      Object.defineProperty(document, "fullscreenEnabled", {
        configurable: true,
        get: () => false,
      }),
    );
    await p.getByRole("button", { name: "전체화면", exact: true }).click();
    await p.getByRole("button", { name: "몰입 모드 종료" }).waitFor();
    assert.equal(
      await p.evaluate(() => document.fullscreenElement === null),
      true,
    );
    await p.keyboard.press("Escape");
    await p.getByRole("button", { name: "전체화면", exact: true }).waitFor();
    await p.evaluate(() => delete document.fullscreenEnabled);
    log.cases.push({
      name: "unsupported fullscreen fallback, Escape restored container",
      mode: "simulated unsupported browser API",
      passed: true,
    });
    await p.getByRole("button", { name: "영상 일시정지" }).click();
    const paused = await points();
    assert(paused.paused);
    await p.waitForTimeout(1100);
    const independent = await call("/me/active-state");
    assert.equal(independent.focus.id, start.id);
    assert.equal(independent.focus.state, "FOCUS");
    await p.getByRole("button", { name: "영상 재생" }).click();
    await waitPlaying();
    const dimensions = [];
    for (const [width, height] of [
      [1440, 900],
      [810, 1080],
      [390, 844],
    ]) {
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(250);
      await p.getByRole("button", { name: "영상 설정" }).click();
      const full = await points();
      assert.equal(full.fit, "contain");
      await p.getByRole("button", { name: "화면 채우기" }).click();
      const fill = await points();
      assert.equal(fill.fit, "cover");
      assert(
        Math.abs(fill.frame[0] / fill.frame[1] - 16 / 9) < 0.001,
        "protect complete plane when extending the backdrop",
      );
      await p.getByRole("button", { name: "영상 설정" }).click();
      await shot("fill-" + width);
      await p.getByRole("button", { name: "영상 설정" }).click();
      await p.getByRole("button", { name: "원본 전체 보기" }).click();
      await p.getByRole("button", { name: "영상 설정" }).click();
      await shot("contain-" + width);
      dimensions.push({
        width,
        height,
        contain: full,
        fill,
        maxFractionHorizontallyClipped: Math.max(
          0,
          1 - fill.frame[0] / fill.frame[1] / (16 / 9),
        ),
      });
    }
    log.cases.push({ name: "aspect ratios and composition", dimensions });
    await p.setViewportSize({ width: 1280, height: 800 });
    const routePattern = /\/media\/cruise(?:-web)?\.mp4(?:\?|$)/;
    await context.route(routePattern, (r) => r.abort("failed"));
    await p.reload();
    await p.getByRole("button", { name: "다시 시도" }).waitFor();
    const unavailable = await points();
    await shot("04-network-failure");
    await context.unroute(routePattern);
    await p.getByRole("button", { name: "다시 시도" }).click();
    await waitPlaying();
    log.cases.push({
      name: "aborted actual MP4 request, unblocked and retried",
      unavailable,
      recovered: await points(),
    });
    await p.getByRole("button", { name: "영상 설정" }).click();
    const initial = await points();
    await p.getByLabel("화질", { exact: true }).selectOption("original");
    await p.waitForFunction(() => {
      const v = document.querySelector(".air-player video");
      return (
        v?.currentSrc.endsWith("/cruise.mp4") &&
        v.readyState >= 2 &&
        v.currentTime > 0
      );
    });
    const original = await points();
    assert(Math.abs(initial.time - original.time) < 5);
    await p.getByLabel("화질", { exact: true }).selectOption("web");
    await p.waitForFunction(() => {
      const v = document.querySelector(".air-player video");
      return (
        v?.currentSrc.endsWith("/cruise-web.mp4") &&
        v.readyState >= 2 &&
        v.currentTime > 0
      );
    });
    log.cases.push({
      name: "same timeline quality switch",
      initial,
      original,
      web: await points(),
    });
    await p.getByLabel("시점", { exact: true }).selectOption("cabin");
    assert(await p.locator(".air-player .model-frame").isVisible());
    assert((await points()).paused);
    await p.getByLabel("시점", { exact: true }).selectOption("cruise");
    await waitPlaying();
    log.cases.push({
      name: "cabin and external view",
      returned: await points(),
    });
    await p.evaluate(() => {
      window.testVideo = document.querySelector(".air-player video");
    });
    await p.evaluate(() => {
      location.hash = "/landmarks";
    });
    await p.waitForFunction(() => !document.querySelector(".air-player"));
    assert(await p.evaluate(() => window.testVideo.paused));
    await p.evaluate(() => {
      location.hash = "/flight";
    });
    if (await p.getByRole("button", { name: "직접 재생" }).isVisible())
      await p.getByRole("button", { name: "직접 재생" }).click();
    await p.waitForFunction(
      () => document.querySelector(".air-player video")?.readyState >= 2,
    );
    const final = await call("/me/active-state");
    assert.equal(final.focus.id, start.id);
    assert.equal(final.journey.id, trip.id);
    log.cases.push({
      name: "route exit stopped previous media; reentry retained canonical records",
      user: member.id,
      journey: trip.id,
      focus: start.id,
      focusedSecondsAtStart: start.focusedSeconds,
      focusedSecondsAtEnd: final.focus.focusedSeconds,
      playbackInstances: await p.locator(".air-player video").count(),
    });
  } catch (e) {
    log.errors.push(String(e));
    log.failure = { url:p.url(), body:(await p.locator("body").innerText().catch(() => "")).slice(0,1200) };
    throw e;
  } finally {
    log.events = await p
      .evaluate(() => window.playerLifecycle || [])
      .catch(() => []);
    try {
      const st = await call("/me/active-state");
      if (st.journey)
        await call("/journeys/" + st.journey.id + "/cancel", "POST", {
          expectedVersion: st.journey.version,
        });
      if (st.focus)
        await call("/focus-sessions/" + st.focus.id + "/end", "POST", {
          expectedVersion: st.focus.version,
        });
    } catch (e) {
      log.errors.push(String(e));
    }
    fs.writeFileSync(
      path.join(out, "controls.json"),
      JSON.stringify(log, null, 2),
    );
    const v = p.video();
    await context.close();
    if (v) {
      await v.saveAs(path.join(out, "controls.webm"));
      await v.delete();
    }
    if (log.errors.length) {
      const archive = path.resolve(resultDir, "../diagnostic/controls-" + new Date().toISOString().replaceAll(":", "-"));
      fs.mkdirSync(path.dirname(archive), { recursive: true });
      fs.renameSync(out, archive);
    } else {
      for (const file of fs.readdirSync(out)) {
        const captured = path.join(out, file);
        fs.copyFileSync(captured, path.join(resultDir, file));
        fs.unlinkSync(captured);
      }
      fs.rmdirSync(out);
    }
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
