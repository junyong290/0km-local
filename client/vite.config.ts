import { cp, copyFile, readFile, writeFile, stat, readdir } from "node:fs/promises";
import { gzip, gzipSync } from "node:zlib";
import { promisify } from "node:util";
import { join, relative, resolve, sep } from "node:path";
import {
  defineConfig,
  loadEnv,
  normalizePath,
  searchForWorkspaceRoot,
  type Plugin,
  type ResolvedConfig,
} from "vite";
import vue from "@vitejs/plugin-vue";
const cruiseOriginal = resolve("../assets/source-media/cruise-original.mp4");

// Keep the canonical GLB readable in Blender. Compress its transfer once per
// revision and let browsers revalidate it across studio and room visits.
function modelTransfer(): Plugin {
  const compress = promisify(gzip);
  // Bound retained memory, and share a pending compression across visits.
  const entries = new Map<string, Promise<Buffer>>();
  return {
    name: "0km-model-transfer",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const name = req.url?.split("?")[0].match(/^\/models\/((?:atelier\/)?[\w-]+\.(?:glb|bin))$/)?.[1];
        if (!name || req.method !== "GET" || req.headers.range) return next();
        res.setHeader("Vary", "Accept-Encoding");
        if (!req.headers["accept-encoding"]?.split(",").some(s => /^\s*gzip\s*(?:;\s*q=(?:1(?:\.0*)?|0\.\d*[1-9]\d*))?\s*$/i.test(s))) return next();
        const file = join(server.config.publicDir, "models", name);
        try {
          const info = await stat(file);
          const tag = 'W/"gzip-' + info.mtimeMs + '-' + info.size + '"';
          res.setHeader("ETag", tag);
          res.setHeader("Cache-Control", "no-cache");
          if (req.headers["if-none-match"] === tag) { res.statusCode = 304; res.end(); return; }
          const key = file + tag;
          let pending = entries.get(key);
          if (!pending) {
            pending = readFile(file).then(data => compress(data, {level: name.startsWith("atelier/") ? 2 : 6}));
            pending.catch(() => entries.delete(key));
          }
          entries.delete(key);
          entries.set(key, pending);
          if (entries.size > 4) entries.delete(entries.keys().next().value!);
          const bytes = await pending;
          res.setHeader("Content-Type", name.endsWith(".glb") ? "model/gltf-binary" : "application/octet-stream");
          res.setHeader("Content-Encoding", "gzip");
          res.setHeader("Content-Length", bytes.length);
          res.end(bytes);
        } catch (err) { next(err); }
      });
    },
  };
}

// Keep one archived original. Vite's local static server handles HEAD and byte ranges.
function localCruise(): Plugin {
  return {
    name: "0km-local-original",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (
          (req.method === "GET" || req.method === "HEAD") &&
          req.url?.split("?")[0] === "/media/cruise.mp4"
        )
          req.url = "/@fs/" + normalizePath(cruiseOriginal);
        next();
      });
    },
  };
}

// Development serves the supplied clips from public/media on loopback.
// Build the release tree from the reviewed asset list, including poster rights.
function publishReviewedMedia(): Plugin {
  let config: ResolvedConfig;
  return {
    name: "0km-reviewed-public-assets",
    apply: "build",
    configResolved(resolved) {
      config = resolved;
    },
    async writeBundle() {
      const source = config.publicDir;
      const destination = resolve(config.root, config.build.outDir);
      const manifest = JSON.parse(
        await readFile(join(source, "media/manifest.json"), "utf8"),
      );
      // Generated aerial texture used by the interactive cutaway.
      const allowed = new Set<string>(["/media/archipelago-75.webp", "/media/apron-1248.webp", "/media/apron-2172.webp"]);
      for (const asset of manifest.assets) {
        if (asset.status === "READY" && asset.usageRightsConfirmed === true) {
          for (const path of [asset.path, asset.posterPath]) {
            if (typeof path === "string" && path.startsWith("/media/"))
              allowed.add(path);
          }
        }
      }
      await cp(source, destination, {
        recursive: true,
        filter(file) {
          const path = "/" + relative(source, file).split(sep).join("/");
          if (!path.startsWith("/media/")) return true;
          return (
            path === "/media/manifest.json" ||
            allowed.has(path) ||
            [...allowed].some((asset) => asset.startsWith(path + "/"))
          );
        },
      });
      const serialized = JSON.stringify(
        manifest,
        (key, value) => {
          if (key === "archivePath") return undefined;
          if ((key === "path" || key === "posterPath") && !allowed.has(value))
            return null;
          if (key === "status" && value === "LOCAL_PREVIEW")
            return "UNAVAILABLE";
          return value;
        },
        2,
      );
      // Compress only models already included in the reviewed release. Keep the
      // original for identity requests. Never spend CPU compressing on a visit.
      const models = join(destination, "models");
      for (const name of [...await readdir(models), ...(await readdir(join(models,"atelier"))).map(f=>"atelier/"+f)]) {
        if (!/\.(glb|bin)$/.test(name)) continue;
        const file = join(models, name);
        const raw = await readFile(file);
        const packed = gzipSync(raw);
        if (packed.length < raw.length) await writeFile(file + ".gz", packed);
      }
      if (allowed.has("/media/cruise.mp4"))
        await copyFile(cruiseOriginal, join(destination, "media/cruise.mp4"));
      await writeFile(
        join(destination, "media/manifest.json"),
        serialized + "\n",
        "utf8",
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "ZERO_");
  const target = env.ZERO_API_ORIGIN || "http://127.0.0.1:18385";
  const server = {
    host: "127.0.0.1",
    port: Number(env.ZERO_CLIENT_PORT || 18386),
    strictPort: true,
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), cruiseOriginal] },
    proxy: { "/api": { target }, "/ws": { target, ws: true } },
  };
  return {
    plugins: [vue(), localCruise(), modelTransfer(), publishReviewedMedia()],
    build: { copyPublicDir: false },
    server,
    preview: server,
  };
});
