// Isolated decoding cost at normal playbackRate. No canvas capture, WebGL or recorder during playback.
const { chromium } = require("playwright-core");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const choice = process.argv[2] || "original";
const file = choice === "original" ? "cruise.mp4" : "cruise-web.mp4";
const out = path.resolve(__dirname, "../evidence/v51/flight/loops");
fs.mkdirSync(out, { recursive: true });
async function run() {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: [
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  const p = await browser.newPage({ viewport: { width: 480, height: 270 } });
  const result = {
    browser: browser.version(),
    choice,
    url: "/media/" + file,
    rate: 1,
    sourceEvents: [],
    passes: [],
    wallStart: new Date().toISOString(),
  };
  const write = () =>
    fs.writeFileSync(
      path.join(out, choice + ".json"),
      JSON.stringify(result, null, 2),
    );
  try {
    await p.goto("http://127.0.0.1:18386/media/manifest.json");
    await p.exposeFunction("loopEvidence", (x) => {
      result.sourceEvents.push(x);
      write();
    });
    await p.exposeFunction("passEvidence", (x) => {
      result.passes.push(x);
      write();
    });
    const measured = await p.evaluate(
      async ({ file }) => {
        document.documentElement.innerHTML =
          '<head><title>Full source decode inspection</title></head><body style="margin:0;background:#161c20"><video style="width:100vw;height:100vh" playsinline muted loop></video></body>';
        const v = document.querySelector("video");
        let previous = 0,
          peak = 0,
          passed = 0,
          last = performance.now(),
          start = last;
        const events = [
          "loadedmetadata",
          "playing",
          "seeking",
          "seeked",
          "stalled",
          "error",
        ];
        for (const type of events)
          v.addEventListener(type, () =>
            window.loopEvidence({
              type,
              t: v.currentTime,
              at: Date.now(),
              ready: v.readyState,
              network: v.networkState,
              error: v.error?.code || null,
            }),
          );
        v.src = "/media/" + file;
        v.muted = true;
        v.loop = true;
        await v.play();
        const data = await new Promise((resolve, reject) => {
          const timer = setInterval(() => {
            if (v.error || performance.now() - start > 30 * 60e3) {
              clearInterval(timer);
              reject(Error("incomplete playback " + passed));
              return;
            }
            const pos = v.currentTime;
            if (previous - pos > v.duration * 0.6) {
              const at = performance.now(),
                q = v.getVideoPlaybackQuality();
              passed++;
              window.passEvidence({
                loop: passed,
                duration: v.duration,
                peak,
                before: previous,
                after: pos,
                realSeconds: (at - last) / 1000,
                playbackRate: v.playbackRate,
                decoded: q.totalVideoFrames,
                dropped: q.droppedVideoFrames,
              });
              last = at;
              peak = 0;
              if (passed === 3) {
                clearInterval(timer);
                resolve({
                  duration: v.duration,
                  decodedWidth: v.videoWidth,
                  decodedHeight: v.videoHeight,
                  totalElapsed: (at - start) / 1000,
                });
              }
            }
            previous = pos;
            peak = Math.max(peak, pos);
          }, 100);
        });
        v.pause();
        return data;
      },
      { file },
    );
    Object.assign(result, measured);
    assert(result.passes.length === 3);
    assert(
      result.passes.every(
        (x) => x.playbackRate === 1 && x.peak > x.duration - 2,
      ),
    );
    result.status = "PASS";
    write();
  } catch (e) {
    result.status = "FAILED";
    result.failure = String(e);
    write();
    throw e;
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
