// Run with node flight-v51.cjs [before|after] against the local development API.
const { chromium } = require("playwright-core");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "../..");
const mode = process.argv[2] || "after";
const out = path.join(root, "tests/evidence/v51/flight", mode);
const host = "http://127.0.0.1:18386";
fs.mkdirSync(out, { recursive: true });
const email = "flight51-" + crypto.randomUUID() + "@example.invalid";
const name = "순항" + Date.now().toString(36);
const report = {
  mode,
  url: host,
  startedAt: new Date().toISOString(),
  errors: [],
  checks: [],
  metadata: [],
  loops: [],
  shots: [],
};
function instrument() {
  window.flightEvents = [];
  const ids = new WeakMap();
  let id = 0;
  for (const e of [
    "loadstart",
    "loadedmetadata",
    "play",
    "playing",
    "pause",
    "seeking",
    "seeked",
    "waiting",
    "stalled",
    "ended",
    "error",
    "emptied",
  ])
    document.addEventListener(
      e,
      (ev) => {
        const v = ev.target;
        if (!(v instanceof HTMLVideoElement)) return;
        if (!ids.has(v)) ids.set(v, ++id);
        window.flightEvents.push({
          at: Date.now(),
          event: e,
          src: v.currentSrc,
          instance: ids.get(v),
          duration: v.duration,
          time: v.currentTime,
          rate: v.playbackRate,
          readyState: v.readyState,
          networkState: v.networkState,
          error: v.error?.code || null,
        });
      },
      true,
    );
}
async function snap(p, n) {
  await p.screenshot({
    path: path.join(out, n + ".jpg"),
    type: "jpeg",
    quality: 78,
  });
  report.shots.push(n);
}
async function call(p, endpoint, method = "GET", b) {
  return p.evaluate(
    async ({ endpoint, method, b }) => {
      const headers = { "Content-Type": "application/json" };
      if (method !== "GET") {
        headers["X-CSRF-TOKEN"] = (
          await (await fetch("/api/v1/auth/csrf")).json()
        ).token;
        headers["Idempotency-Key"] = crypto.randomUUID();
      }
      const r = await fetch("/api/v1" + endpoint, {
        method,
        headers,
        body: b === undefined ? undefined : JSON.stringify(b),
      });
      if (!r.ok) throw Error(endpoint + " " + r.status);
      return r.json();
    },
    { endpoint, method, b },
  );
}
async function media(p) {
  return p
    .locator("video")
    .first()
    .evaluate((v) => {
      const r = v.getBoundingClientRect();
      return {
        src: v.currentSrc,
        seconds: v.duration,
        time: v.currentTime,
        rate: v.playbackRate,
        w: v.videoWidth,
        h: v.videoHeight,
        box: [r.width, r.height],
        fit: getComputedStyle(v).objectFit,
        paused: v.paused,
        ready: v.readyState,
        net: v.networkState,
        loop: v.loop,
        volume: v.volume,
      };
    });
}
async function waitClip(p, role) {
  await p.waitForFunction(
    (r) =>
      [...document.querySelectorAll("video")].some(
        (v) =>
          v.currentSrc.includes(r) && v.currentTime > 0.04 && v.readyState >= 2,
      ),
    role,
    { timeout: 300000, polling: 150 },
  );
}
async function loops(p, count) {
  const v = await media(p),
    samples = [],
    boundaries = [];
  let prev = v.time,
    max = prev,
    start = Date.now();
  const deadline = Date.now() + count * v.seconds * 1000 * 5 + 60000;
  const proof = {
    source: v.src,
    duration: v.seconds,
    rate: v.rate,
    boundaries,
    samples,
  };
  report.loops.push(proof);
  while (boundaries.length < count && Date.now() < deadline) {
    await p.waitForTimeout(220);
    const x = await media(p);
    assert.equal(x.src, v.src);
    assert.equal(x.rate, 1);
    samples.push({ at: Date.now(), time: x.time });
    if (x.time + v.seconds * 0.65 < prev) {
      boundaries.push({ at: Date.now(), maxBeforeWrap: max, after: x.time });
      max = x.time;
      fs.writeFileSync(
        path.join(out, "loop-progress.json"),
        JSON.stringify(proof, null, 2),
      );
    } else max = Math.max(max, x.time);
    prev = x.time;
  }
  assert.equal(boundaries.length, count);
  proof.observedWallSeconds = (Date.now() - start) / 1000;
  assert(boundaries.every((x) => x.maxBeforeWrap > v.seconds - 2));
  return v;
}
function landingFixture(j, owner) {
  assert.match(j.id, /^[a-f0-9-]{36}$/);
  assert.match(owner, /^[a-f0-9-]{36}$/);
  assert.equal(j.endsMs - j.startedMs, 51900000);
  const mysql = path.join(process.env.ZKM_V5_MYSQL_HOME, "bin/mysql.exe");
  const env = {
    ...process.env,
    MYSQL_PWD: fs
      .readFileSync(path.join(process.env.ZKM_V5_RUNTIME, "app.pass"), "utf8")
      .trim(),
  };
  const sql =
    "SET @end=ROUND(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000)+17500; UPDATE journey j JOIN member m ON m.id=j.user_id SET j.start_ms=@end-51900000,j.end_ms=@end WHERE j.id='" +
    j.id +
    "' AND m.id='" +
    owner +
    "' AND m.email='" +
    email +
    "' AND j.state='ACTIVE'; SELECT ROW_COUNT()";
  assert.equal(
    execFileSync(
      mysql,
      [
        "--no-defaults",
        "--host=127.0.0.1",
        "--port=13385",
        "--user=zkm_v5_app",
        "--protocol=TCP",
        "--batch",
        "--skip-column-names",
        "zkm_v5_studio",
        "--execute",
        sql,
      ],
      { env, encoding: "utf8" },
    ).trim(),
    "1",
  );
}
async function run() {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: [
      "--enable-unsafe-swiftshader",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
    ],
  });
  report.browser = browser.version();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    recordVideo: {
      dir: out,
      size:
        mode === "after"
          ? { width: 640, height: 400 }
          : { width: 800, height: 500 },
    },
    reducedMotion: "reduce",
  });
  const p = await context.newPage();
  await p.addInitScript(instrument);
  p.on("pageerror", (e) => report.errors.push(e.message));
  p.setDefaultTimeout(45000);
  let trip, focusId;
  try {
    await p.goto(host + "/#/flight");
    const u = await call(p, "/auth/signup", "POST", {
      email,
      password: crypto.randomBytes(18).toString("hex"),
      nickname: name,
    });
    await p.reload();
    await p.getByRole("button", { name: /ICN.*CDG/ }).click();
    await snap(p, "01-route-plan");
    await p
      .getByRole("button", { name: /객실 단면 보기|좌석 선택하기/ })
      .click();
    await p.getByRole("button", { name: "01A", exact: true }).click();
    await p.waitForTimeout(1400);
    await snap(p, "02-seat");
    await p.getByRole("button", { name: /01A.*좌석 확정/ }).click();
    await p.locator(".tear-track").waitFor();
    await snap(p, "03-ticket");
    await Promise.all([
      p
        .getByRole("button", {
          name: /탑승권 절취 · 출발|한 번에 절취|점선 찢고 출발/,
        })
        .click(),
      mode === "before"
        ? Promise.resolve()
        : waitClip(p, "departure").then(async () => {
            report.metadata.push(await media(p));
            await snap(p, "04-departure");
          }),
    ]);
    const state = await call(p, "/me/active-state");
    trip = state.journey;
    focusId = state.focus.id;
    await waitClip(p, "cruise");
    report.metadata.push(await media(p));
    await snap(p, "05-cruise");
    if (mode === "before") {
      await loops(p, 2);
      await p.setViewportSize({ width: 390, height: 844 });
      await snap(p, "06-mobile");
      report.metadata.push(await media(p));
    } else {
      if (mode === "after") {
        const first = await p.evaluate(() =>
          window.flightEvents.find(
            (e) => e.event === "playing" && e.src.includes("cruise"),
          ),
        );
        assert(
          first && first.time < 0.25,
          "Observed original start of first lap",
        );
        await loops(p, 3);
      } else await p.waitForTimeout(2500);
      report.preRecoveryEvents = await p.evaluate(() => window.flightEvents);
      await after(p, trip, u.id, focusId);
    }
    report.mediaEvents = await p.evaluate(() => window.flightEvents);
  } catch (e) {
    report.errors.push(String(e));
    throw e;
  } finally {
    try {
      const st = await call(p, "/me/active-state");
      if (st.journey)
        await call(p, "/journeys/" + st.journey.id + "/cancel", "POST", {
          expectedVersion: st.journey.version,
        });
      if (st.focus)
        await call(p, "/focus-sessions/" + st.focus.id + "/end", "POST", {
          expectedVersion: st.focus.version,
        });
    } catch (e) {
      report.errors.push("QA cleanup: " + e.message);
    }
    if (!report.mediaEvents)
      report.mediaEvents = await p
        .evaluate(() => window.flightEvents)
        .catch(() => []);
    fs.writeFileSync(
      path.join(out, "browser.json"),
      JSON.stringify(report, null, 2),
    );
    const recorded = p.video();
    await context.close();
    if (recorded) {
      await recorded.saveAs(path.join(out, "flight-flow.webm"));
      await recorded.delete();
    }
    await browser.close();
  }
}
async function after(p, trip, uid, focusId) {
  await snap(p, "06-full-cruise");
  await p.getByRole("button", { name: "전체화면", exact: true }).click();
  await p.waitForFunction(() =>
    document.fullscreenElement?.contains(document.querySelector("video")),
  );
  await p.getByRole("button", { name: "전체화면 종료", exact: true }).waitFor();
  await snap(p, "07-fullscreen");
  await p.getByRole("button", { name: "전체화면 종료", exact: true }).click();
  await p.setViewportSize({ width: 390, height: 844 });
  await snap(p, "08-mobile-full-frame");
  await p.getByRole("button", { name: "영상 설정" }).click();
  await p.getByRole("button", { name: "화면 채우기", exact: true }).click();
  await p.getByRole("button", { name: "영상 설정" }).click();
  await snap(p, "09-mobile-fill");
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.reload();
  await waitClip(p, "cruise");
  const st = await call(p, "/me/active-state");
  assert.equal(st.focus.id, focusId);
  assert.equal(st.journey.id, trip.id);
  report.checks.push({
    recoveredJourney: trip.id,
    sameFocus: focusId,
    clip: await media(p),
  });
  landingFixture(trip, uid);
  await waitClip(p, "landing");
  report.metadata.push(await media(p));
  await snap(p, "10-landing");
  await p.getByRole("heading", { name: "도착 라운지" }).waitFor();
  await p.waitForFunction(
    () =>
      window.flightEvents.some(
        (e) => e.event === "ended" && e.src.includes("landing"),
      ),
    null,
    { timeout: 70000 },
  );
  await snap(p, "11-arrival");
  const end = await call(p, "/me/active-state");
  assert.equal(end.focus.id, focusId);
  assert.equal(end.focus.state, "FOCUS");
  report.checks.push({
    fullScreenAndHud: true,
    fixture: "only the new QA account; route duration retained",
    arrivalWhileFocusContinues: true,
  });
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
