import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createServer, mergeConfig, preview as vitePreview, transformWithEsbuild } from "vite";
import { ENGINE_ROOT, RUNTIME_DIR } from "../build/config.js";
import { generatePages } from "../build/generate.js";
import { createSitemap } from "../build/sitemap.js";
import { JSX_FACTORY, JSX_FRAGMENT } from "../build/load.js";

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

function jsxPlugin(site) {
  const projectRoot = normalize(site.root) + "/";
  const engineRoot = normalize(ENGINE_ROOT) + "/";
  return {
    name: "htmlmize:jsx",
    enforce: "pre",
    async transform(code, id) {
      const file = id.split("?")[0];
      if (!/\.(jsx|js)$/.test(file)) return null;
      const normalized = normalize(file);
      if (!normalized.startsWith(projectRoot) || normalized.includes("/node_modules/")) return null;
      if (normalized.startsWith(engineRoot)) return null;
      const result = await transformWithEsbuild(code, file, {
        loader: "jsx",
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
  const require = createRequire(path.join(site.root, "package.json"));
  let resolved;
  try {
    resolved = require.resolve("@tailwindcss/vite");
  } catch {
    throw new Error('styleEngine is "tailwind" but @tailwindcss/vite is not installed. Run: npm install -D tailwindcss @tailwindcss/vite');
  }
  const mod = await import(pathToFileURL(resolved).href);
  const plugin = mod.default ?? mod;
  return [plugin()];
}

const IGNORED_TOP_LEVEL = new Set([".htmlmize", "dist", "node_modules", "public", "css", ".git"]);

/** True when a changed file could alter the generated pages (checked relative to the project root). */
function affectsPages(site, file) {
  const relative = path.relative(site.root, file);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return false;
  if (IGNORED_TOP_LEVEL.has(relative.split(path.sep)[0])) return false;
  const base = path.basename(file);
  if (base === "package.json" || base === "package-lock.json") return false;
  return /\.(jsx?|mjs|json)$/.test(base);
}

function devPlugin(site) {
  return {
    name: "htmlmize:dev",
    apply: "serve",
    configureServer(server) {
      let timer = null;
      let running = false;
      let again = false;

      const regenerate = async changed => {
        if (running) { again = true; return; }
        running = true;
        try {
          if (changed && /site\.config\.m?js$/.test(changed)) await site.reload();
          // Only pages whose HTML actually changed are rewritten, so Vite reloads
          // just those (and only if you're viewing one). CSS is hot-swapped by Vite.
          const { written } = await generatePages(site);
          if (written) server.config.logger.info(`htmlmize: ${written} page(s) updated`);
        } catch (error) {
          // Keep serving the last good output; the error is shown in the terminal.
          server.config.logger.error(`htmlmize: ${error.message}`);
        } finally {
          running = false;
          if (again) { again = false; regenerate(); }
        }
      };

      const onFile = file => {
        if (!affectsPages(site, file)) return;
        clearTimeout(timer);
        timer = setTimeout(() => regenerate(file), 80);
      };
      server.watcher.on("change", onFile);
      server.watcher.on("add", onFile);
      server.watcher.on("unlink", onFile);

      server.middlewares.use(async (req, res, next) => {
        try {
          if (req.method !== "GET" && req.method !== "HEAD") return next();
          const pathname = decodeURIComponent((req.url || "/").split("?")[0]);

          const sitemap = site.config.sitemap;
          if (sitemap.enabled && pathname === `/${sitemap.path}`) {
            const manifest = path.join(site.dirs.generated, "sitemap-manifest.json");
            if (!fs.existsSync(manifest)) return next();
            res.setHeader("Content-Type", "application/xml");
            res.end(createSitemap(JSON.parse(fs.readFileSync(manifest, "utf8"))));
            return;
          }

          if (pathname.includes("\0") || (path.extname(pathname) && !pathname.endsWith(".html"))) return next();
          const clean = pathname.replace(/\/+$/, "").replace(/^\/+/, "").replace(/\.html$/, "");
          const candidates = [clean ? `${clean}.html` : "index.html", path.join(clean, "index.html")];
          for (const candidate of candidates) {
            const file = path.resolve(site.dirs.generated, candidate);
            if (!file.startsWith(site.dirs.generated + path.sep)) continue;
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
export async function createViteConfig(site, { command = "build", outDir = site.dirs.dist } = {}) {
  const base = {
    root: site.root,
    logLevel: command === "build" ? "warn" : "info",
    appType: "mpa",
    publicDir: site.dirs.public,
    plugins: [jsxPlugin(site), devPlugin(site), ...(await tailwindPlugins(site))],
    resolve: { alias: aliasEntries(site) },
    optimizeDeps: { exclude: ["htmlmize"] },
    server: { fs: { allow: [site.root, ENGINE_ROOT] } },
    build: {
      outDir,
      emptyOutDir: true,
      minify: "esbuild",
      rollupOptions: { input: command === "build" ? htmlFiles(site) : undefined }
    }
  };
  return mergeConfig(base, site.config.vite ?? {});
}

export async function createDevServer(site, options = {}) {
  await generatePages(site);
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
