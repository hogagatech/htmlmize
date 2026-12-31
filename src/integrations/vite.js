import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createServer, mergeConfig, preview as vitePreview, transformWithEsbuild } from "vite";
import { ENGINE_ROOT, RUNTIME_DIR } from "../build/config.js";
import { generatePages } from "../build/generate.js";
import { createSitemap } from "../build/sitemap.js";
import { JSX_FACTORY, JSX_FRAGMENT } from "../build/load.js";
import { compileTranslationsPlugin } from "./compile-translations.js";

const posix = p => p.split(path.sep).join("/");
const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Absolute file path of the runtime, which the JSX plugin imports from every transformed file. */
const RUNTIME_FILE = posix(path.join(RUNTIME_DIR, "runtime.js"));

/** Every generated page as a Rollup input: { "pages/index": "/abs/.htmlmize/pages/index.html" } */
export function htmlFiles(site) {
  const inputs = {};
  const base = site.dirs.generated;
  if (!fs.existsSync(base)) return inputs;
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.name.endsWith(".html")) inputs[posix(path.relative(base, file)).replace(/\.html$/, "")] = file;
    }
  })(base);
  return inputs;
}

/**
 * Vite alias entries for the project's `alias` config. The lookahead makes "@"
 * match "@/x" and "@" itself, but never "@scope/pkg" or "@tailwindcss/vite".
 */
export function aliasEntries(site) {
  return Object.entries(site.config.alias).map(([key, target]) => ({
    find: new RegExp(`^${escapeRegExp(key)}(?=/|$)`),
    replacement: posix(path.resolve(site.root, target))
  }));
}

/**
 * Compile the project's JSX for the browser, the same way the Node side does:
 * the engine's `h` is injected under a private name, so no `import` is needed in pages.
 */
// Vite module ids always use "/", even on Windows, and drive letters can differ in case.
const normalize = p => {
  const value = posix(path.resolve(p));
  return process.platform === "win32" ? value.toLowerCase() : value;
};

/**
 * trimJs: Seo, Head, Script and Island only produce server output (the browser never reads
 * it), yet an interactive page imports them. Replace them with no-ops in the browser bundle.
 */
function trimJsPlugin() {
  const engineRoot = normalize(ENGINE_ROOT) + "/";
  return {
    name: "htmlmize:trim-js",
    enforce: "pre",
    load(id) {
      const file = normalize(id.split("?")[0]);
      const match = /\/src\/components\/(Seo|Head|Script|Island)\.js$/.exec(file);
      if (!match || !file.startsWith(engineRoot)) return null;
      return `export default function ${match[1]}() { return null; }`;
    }
  };
}

function jsxPlugin(site) {
  const projectRoot = normalize(site.root) + "/";
  const engineRoot = normalize(ENGINE_ROOT) + "/";
  return {
    name: "htmlmize:jsx",
    enforce: "pre",
    async transform(code, id) {
      const file = id.split("?")[0];
      if (!/\.(jsx|js|tsx|ts)$/.test(file)) return null;
      const normalized = normalize(file);
      if (!normalized.startsWith(projectRoot) || normalized.includes("/node_modules/")) return null;
      if (normalized.startsWith(engineRoot)) return null;
      const result = await transformWithEsbuild(code, file, {
        loader: /\.tsx$/.test(file) ? "tsx" : /\.ts$/.test(file) ? "ts" : "jsx",
        jsx: "transform",
        jsxFactory: JSX_FACTORY,
        jsxFragment: JSX_FRAGMENT,
        sourcemap: true,
        banner: `import { h as ${JSX_FACTORY}, Fragment as ${JSX_FRAGMENT} } from ${JSON.stringify(RUNTIME_FILE)};`
      });
      return { code: result.code, map: result.map };
    }
  };
}

async function tailwindPlugins(site) {
  if (site.config.styleEngine !== "tailwind") return [];
  let resolved;
  for (const base of [import.meta.url, pathToFileURL(path.join(site.root, "package.json")).href]) {
    try { resolved = createRequire(base).resolve("@tailwindcss/vite"); break; } catch { /* try the next location */ }
  }
  if (!resolved) throw new Error('styleEngine is "tailwind" but @tailwindcss/vite could not be found. Reinstall htmlmize (it depends on it).');
  const mod = await import(pathToFileURL(resolved).href);
  const plugin = mod.default ?? mod;
  return [plugin()];
}

const IGNORED_TOP_LEVEL = new Set([".htmlmize", "dist", "node_modules", ".git"]);
const ASSET_OR_CSS_EXT = /\.(css|scss|sass|less|styl|pcss|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|eot|mp4|webm|mp3|wav)$/i;
const PAGE_AFFECTING_EXT = /\.(jsx?|tsx?|mjs|mts|json)$/i;

function getProjectRelative(site, file) {
  const relative = path.relative(site.root, file);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return relative;
}

function isCssOrAsset(site, file) {
  const relative = getProjectRelative(site, file);
  if (!relative) return false;
  const top = relative.split(path.sep)[0];
  if (top === ".htmlmize" || top === "dist" || top === "node_modules" || top === ".git") return false;
  if (top === "public" || top === "css") return true;
  return ASSET_OR_CSS_EXT.test(file);
}

/** True when a changed file could alter the generated pages (checked relative to the project root). */
function affectsPages(site, file) {
  const relative = getProjectRelative(site, file);
  if (!relative) return false;
  const top = relative.split(path.sep)[0];
  if (IGNORED_TOP_LEVEL.has(top)) return false;
  if (isCssOrAsset(site, file)) return false;
  const base = path.basename(file);
  if (base === "package.json" || base === "package-lock.json") return false;
  return PAGE_AFFECTING_EXT.test(base);
}

function toRoutePath(site, filePath) {
  if (!filePath) return null;
  const rel = posix(path.relative(site.dirs.generated, filePath));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  if (rel === "index.html") return "/";
  if (rel.endsWith("/index.html")) return `/${rel.slice(0, -"/index.html".length)}/`;
  if (rel.endsWith(".html")) return `/${rel.slice(0, -".html".length)}`;
  return null;
}

function sendFullReload(server, site, changedFiles) {
  const routes = Array.from(
    new Set(
      (changedFiles ?? [])
        .map(file => toRoutePath(site, file))
        .filter(Boolean)
    )
  );

  if (routes.length === 1) {
    server.ws.send({ type: "full-reload", path: routes[0] });
  } else {
    server.ws.send({ type: "full-reload", path: "*" });
  }
}

/** cleanUrls: dist/about has no extension, so `htmlmize preview` has to say it is HTML. */
function previewPlugin(site) {
  return {
    name: "htmlmize:preview",
    configurePreviewServer(server) {
      if (!site.config.cleanUrls) return;
      server.middlewares.use((req, res, next) => {
        if (req.method !== "GET" && req.method !== "HEAD") return next();
        const pathname = decodeURIComponent((req.url || "/").split("?")[0]);
        if (path.extname(pathname)) return next();
        const base = path.resolve(site.dirs.dist, `.${pathname}`);
        for (const file of [base, path.join(base, "index")]) {
          if (file.startsWith(site.dirs.dist) && fs.existsSync(file) && fs.statSync(file).isFile()) {
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(req.method === "HEAD" ? undefined : fs.readFileSync(file));
            return;
          }
        }
        next();
      });
    }
  };
}

function devPlugin(site) {
  return {
    name: "htmlmize:dev",
    apply: "serve",
    configureServer(server) {
      let timer = null;
      let running = false;
      let pendingBuild = false;
      let pendingConfigReload = false;

      const regenerate = async () => {
        if (running) {
          pendingBuild = true;
          return;
        }
        running = true;
        const shouldReloadConfig = pendingConfigReload;
        pendingConfigReload = false;

        try {
          if (shouldReloadConfig) await site.reload();
          const result = await generatePages(site, { command: "serve" });
          const written = typeof result === "number" ? result : (result?.written ?? 0);
          const changedFiles = Array.isArray(result?.files)
            ? result.files
            : Array.isArray(result?.writtenFiles)
              ? result.writtenFiles
              : [];

          if (written > 0) {
            server.config.logger.info(`htmlmize: ${written} page(s) updated`);
            sendFullReload(server, site, changedFiles);
          }
        } catch (error) {
          // Keep serving the last good output; the error is shown in the terminal.
          server.config.logger.error(`htmlmize: ${error.message}`);
        } finally {
          running = false;
          if (pendingBuild || pendingConfigReload) {
            pendingBuild = false;
            queueMicrotask(() => {
              void regenerate();
            });
          }
        }
      };

      const scheduleRegenerate = (file, delay = 80) => {
        if (file && /site\.config\.m?js$/.test(file)) {
          pendingConfigReload = true;
        }
        clearTimeout(timer);
        timer = setTimeout(() => {
          void regenerate();
        }, delay);
      };

      const onFile = file => {
        if (isCssOrAsset(site, file)) {
          // Let Vite handle CSS HMR and public/asset updates without rebuilding HTML or forcing a reload.
          return;
        }
        if (!affectsPages(site, file)) return;
        scheduleRegenerate(file, 80);
      };

      server.watcher.on("change", onFile);
      server.watcher.on("add", onFile);
      server.watcher.on("unlink", onFile);

      server.middlewares.use(async (req, res, next) => {
        try {
          if (req.method !== "GET" && req.method !== "HEAD") return next();
          const pathname = decodeURIComponent((req.url || "/").split("?")[0]);

          const sitemap = site.config.sitemap;
          if (sitemap?.enabled && pathname === `/${sitemap.path}`) {
            const manifest = path.join(site.dirs.generated, "sitemap-manifest.json");
            if (!fs.existsSync(manifest)) return next();
            res.setHeader("Content-Type", "application/xml");
            res.end(createSitemap(JSON.parse(fs.readFileSync(manifest, "utf8"))));
            return;
          }

          // translations: "external" -> /<locale>/t-<page>.js (generated, not a project file)
          if (/^\/[^/]+\/t-[^/]+\.js$/.test(pathname)) {
            const file = path.resolve(site.dirs.i18n, pathname.slice(1));
            if (file.startsWith(path.resolve(site.dirs.i18n) + path.sep) && fs.existsSync(file)) {
              res.setHeader("Content-Type", "text/javascript; charset=utf-8");
              res.setHeader("Cache-Control", "no-cache");
              res.end(fs.readFileSync(file));
              return;
            }
          }

          if (pathname.includes("\0") || (path.extname(pathname) && !pathname.endsWith(".html"))) return next();
          const clean = pathname.replace(/\/+$/, "").replace(/^\/+/, "").replace(/\.html$/, "");
          const candidates = [clean ? `${clean}.html` : "index.html", path.join(clean, "index.html")];
          const generatedRoot = path.resolve(site.dirs.generated);
          for (const candidate of candidates) {
            const file = path.resolve(generatedRoot, candidate);
            if (!file.startsWith(generatedRoot + path.sep)) continue;
            if (fs.existsSync(file) && fs.statSync(file).isFile()) {
              const html = await server.transformIndexHtml(req.url, fs.readFileSync(file, "utf8"));
              res.setHeader("Content-Type", "text/html; charset=utf-8");
              res.end(html);
              return;
            }
          }
          next();
        } catch (error) {
          next(error);
        }
      });
    }
  };
}

/** The complete Vite config for a project. Used by dev, build and preview. */
export async function createViteConfig(site, { command = "build", outDir = site.dirs.dist, compile = null, input = null } = {}) {
  const base = {
    root: site.root,
    logLevel: command === "build" ? "warn" : "info",
    appType: "mpa",
    publicDir: site.dirs.public,
    plugins: [
      jsxPlugin(site),
      ...(command === "build" && site.config.trimJs ? [trimJsPlugin()] : []),
      ...(compile ? [compileTranslationsPlugin(site, compile)] : []),
      devPlugin(site),
      previewPlugin(site),
      ...(await tailwindPlugins(site))
    ],
    resolve: { alias: aliasEntries(site) },
    optimizeDeps: { exclude: ["htmlmize"] },
    server: { fs: { allow: [site.root, ENGINE_ROOT] } },
    build: {
      outDir,
      emptyOutDir: true,
      minify: "esbuild",
      rollupOptions: { input: command === "build" ? (input ?? htmlFiles(site)) : undefined }
    }
  };
  return mergeConfig(base, site.config.vite ?? {});
}

export async function createDevServer(site, options = {}) {
  await generatePages(site, { command: "serve" });
  const config = await createViteConfig(site, { command: "serve" });
  const server = await createServer(mergeConfig(config, {
    configFile: false,
    server: { port: options.port, host: options.host, open: options.open }
  }));
  await server.listen();
  server.printUrls();
  return server;
}

export async function preview(site, options = {}) {
  const config = await createViteConfig(site, { command: "serve" });
  const server = await vitePreview(mergeConfig(config, {
    configFile: false,
    preview: { port: options.port, host: options.host }
  }));
  server.printUrls();
  return server;
}
