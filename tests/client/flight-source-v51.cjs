const { chromium } = require("playwright-core");
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../..");
const out = path.join(root, "tests/evidence/v51/flight/source");
fs.mkdirSync(out, { recursive: true });
async function digest(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}
async function run() {
  const host = "http://127.0.0.1:18386";
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const p = await browser.newPage();
  const audit = {
    at: new Date().toISOString(),
    browser: browser.version(),
    assets: [],
  };
  try {
    await p.goto(host + "/media/manifest.json");
    const m = await p.evaluate(() =>
      fetch("/media/manifest.json").then((r) => r.json()),
    );
    for (const a of m.assets.filter((x) =>
      ["departure", "cruise", "landing"].includes(x.id),
    )) {
      const file =
        a.id === "cruise"
          ? path.join(root, "assets/source-media/cruise-original.mp4")
          : path.join(root, "client/public", a.path);
      const sha = await digest(file);
      assert.equal(sha, a.sha256);
      const ranged = await p.request.get(host + a.path, {
        headers: { Range: "bytes=0-2047" },
      });
      assert.equal(ranged.status(), 206);
      const result = await p.evaluate(
        async ({ url, id }) => {
          const v = document.createElement("video");
          v.preload = "metadata";
          v.muted = true;
          v.playsInline = true;
          const wait = (e) =>
            new Promise((resolve, reject) => {
              const t = setTimeout(() => reject(Error("timeout " + e)), 25000);
              v.addEventListener(
                e,
                () => {
                  clearTimeout(t);
                  resolve();
                },
                { once: true },
              );
            });
          let ready = wait("loadedmetadata");
          v.src = url;
          await ready;
          const actual = v.duration,
            w = v.videoWidth,
            h = v.videoHeight;
          const times =
            id === "cruise"
              ? [0.15, 4, 10, 16, 22, 28, 34, 40, 46, 52, 58, actual - 0.2]
              : [
                  0.15,
                  actual * 0.25,
                  actual * 0.5,
                  actual * 0.75,
                  actual - 0.22,
                ];
          const columns = id === "cruise" ? 4 : 3,
            tw = 266,
            th = 150,
            caption = 20;
          const canvas = document.createElement("canvas");
          canvas.width = columns * tw;
          canvas.height = Math.ceil(times.length / columns) * (th + caption);
          const c = canvas.getContext("2d");
          c.fillStyle = "#152129";
          c.fillRect(0, 0, canvas.width, canvas.height);
          for (const [index, t] of times.entries()) {
            ready = wait("seeked");
            v.currentTime = t;
            await ready;
            const x = (index % columns) * tw,
              y = Math.floor(index / columns) * (th + caption);
            c.drawImage(v, x, y, tw, th);
            c.fillStyle = "#fff";
            c.font = "12px sans-serif";
            c.fillText(t.toFixed(2) + " s", x + 6, y + th + 14);
          }
          v.removeAttribute("src");
          v.load();
          return {
            actual,
            w,
            h,
            times,
            jpeg: canvas.toDataURL("image/jpeg", 0.83).split(",")[1],
          };
        },
        { url: a.path, id: a.id },
      );
      fs.writeFileSync(
        path.join(out, a.id + "-frames.jpg"),
        Buffer.from(result.jpeg, "base64"),
      );
      delete result.jpeg;
      assert(Math.abs(a.durationMs / 1000 - result.actual) < 0.12);
      audit.assets.push({
        id: a.id,
        src: a.path,
        sha256: sha,
        actualBytes: fs.statSync(file).size,
        range: ranged.headers()["content-range"],
        declaredSeconds: a.durationMs / 1000,
        ...result,
      });
      fs.writeFileSync(
        path.join(out, "metadata.json"),
        JSON.stringify(audit, null, 2),
      );
    }
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
