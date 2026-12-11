// Run after the production build, with the local development server listening.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../..");
const dest = path.join(root, "client/dist/media");
const manifest = (directory) =>
  JSON.parse(fs.readFileSync(path.join(directory, "manifest.json"), "utf8"));
async function run() {
  const local = manifest(path.join(root, "client/public/media"));
  const release = manifest(dest);
  const allowed = new Set(
    local.assets
      .filter((a) => a.usageRightsConfirmed && a.status === "READY")
      .flatMap((a) => [a.path, a.posterPath])
      .filter(Boolean)
      .map((p) => path.basename(p)),
  );
  const packaged = fs.readdirSync(dest).filter((f) => f !== "manifest.json");
  for (const file of packaged)
    assert(allowed.has(file), "Unreviewed file: " + file);
  assert(!JSON.stringify(release).includes("archivePath"));
  const assets = [];
  for (const id of [
    "intro-flight",
    "departure",
    "departure-web",
    "cruise",
    "cruise-web",
    "landing",
    "landing-web",
    "cruise-fixed",
  ]) {
    const input = local.assets.find((a) => a.id === id);
    const output = release.assets.find((a) => a.id === id);
    assert(input && output);
    if (!input.usageRightsConfirmed) {
      assert.equal(output.path, null);
      assert(
        !output.posterPath || allowed.has(path.basename(output.posterPath)),
      );
      assert(!["READY", "LOCAL_PREVIEW"].includes(output.status));
    }
    const item = {
      id,
      localStatus: input.status,
      releaseStatus: output.status,
      releasePath: output.path,
      releasePoster: output.posterPath,
    };
    if (input.path) {
      const res = await fetch("http://127.0.0.1:18386" + input.path, {
        headers: { Range: "bytes=0-2047" },
      });
      assert.equal(res.status, 206);
      assert.equal((await res.arrayBuffer()).byteLength, 2048);
      item.localRange = res.headers.get("content-range");
    }
    assets.push(item);
  }
  const report = {
    checkedAt: new Date().toISOString(),
    packaged,
    assets,
    status: "PASS",
  };
  fs.writeFileSync(
    path.join(root, "tests/evidence/v51/flight/release.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
