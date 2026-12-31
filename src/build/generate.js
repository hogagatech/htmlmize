import fs from "node:fs";
import path from "node:path";
import { createContext, withContext, renderNode, handlersScript, escapeHtml } from "../runtime/runtime.js";
import { createServerHookAdapter, withHookAdapter } from "../runtime/hooks.js";
import { clearCache, compileModule } from "./load.js";
import { RUNTIME_DIR } from "./config.js";
import { pageUrl } from "../runtime/urls.js";
import { assertTranslationMode, createTranslator, dictionaryScript, externalDictionary, loadTranslations } from "../integrations/translations.js";

const SOURCE_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js"];
const posix = p => p.split(path.sep).join("/");

const pageId = slug => (slug ? slug.replaceAll("/", "__") : "index");

const urlFor = (config, locale, slug) => pageUrl(config, locale, slug);

function importPath(fromDir, target) {
  const relative = posix(path.relative(fromDir, target));
  return relative.startsWith(".") ? relative : `./${relative}`;
}

/** pages/**.{jsx,js,tsx,ts} -> [{ slug, file }]. "index" at the top level is the site root. */
function discoverPages(site) {
  const root = site.dirs.pages;
  if (!fs.existsSync(root)) throw new Error(`Missing required pages/ directory: ${root}`);
  const found = [];
  (function walk(dir, prefix) {
    const items = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      if (item.name.startsWith("_") || item.name.startsWith(".")) continue; // _partials are not pages
      const full = path.join(dir, item.name);
      if (item.isDirectory()) { walk(full, `${prefix}${item.name}/`); continue; }
      const ext = path.extname(item.name);
      if (!SOURCE_EXTENSIONS.includes(ext)) continue;
      const base = item.name.slice(0, -ext.length);
      found.push({ slug: prefix === "" && base === "index" ? "" : `${prefix}${base}`, file: full });
    }
  })(root, "");

  const seen = new Map();
  for (const page of found) {
    if (seen.has(page.slug)) {
      throw new Error(`Two files produce the same page: ${path.relative(site.root, seen.get(page.slug))} and ${path.relative(site.root, page.file)}`);
    }
    seen.set(page.slug, page.file);
  }
  if (!found.length) throw new Error("No pages found. Add pages/index.jsx or pages/index.tsx (or any file in pages/).");
  return found;
}

async function loadIslands(site) {
  const islands = {};
  const dir = site.dirs.islands;
  if (!fs.existsSync(dir)) return islands;
  for (const name of fs.readdirSync(dir).sort()) {
    const ext = path.extname(name);
    if (!SOURCE_EXTENSIONS.includes(ext) || name.startsWith("_")) continue;
    const key = name.slice(0, -ext.length);
    if (islands[key]) throw new Error(`Two islands are named "${key}" in islands/.`);
    const file = path.join(dir, name);
    const component = await compileModule(file, { root: site.root, cacheDir: site.dirs.cache, alias: site.config.alias });
    if (typeof component !== "function") throw new Error(`islands/${name} must export a default component function.`);
    islands[key] = { file, component };
  }
  return islands;
}

/** The small, locale-independent object a browser entry needs to rebuild t(), href()... */
function pageConfigFor(site, page) {
  const { config } = site;
  return {
    slug: page.slug,
    defaultLocale: config.defaultLocale,
    locales: config.locales,
    translations: page.clientMode,
    cleanUrls: config.cleanUrls,
    siteName: config.siteName,
    siteUrl: config.siteUrl,
    defaultImage: config.seo.defaultImage || "",
    defaultRobots: config.seo.robots || "",
    localeUrls: Object.fromEntries(config.locales.map(locale => [
      locale, new URL(urlFor(config, locale, page.slug), config.siteUrl).href
    ]))
  };
}

/** Browser entries (bundled by Vite): one for an interactive page, one for a page's islands. */
function writeEntries(site, pages, islands) {
  fs.rmSync(site.dirs.entries, { recursive: true, force: true });
  const runtime = posix(RUNTIME_DIR);

  for (const page of pages) {
    const dir = path.join(site.dirs.entries, page.id);
    const pageConfig = JSON.stringify(pageConfigFor(site, page));

    if (page.interactive) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "page.js"), [
        `import Page from ${JSON.stringify(importPath(dir, page.file))};`,
        `import { mountInteractivePage, createClientContext } from ${JSON.stringify(`${runtime}/interactive-runtime.js`)};`,
        `const context = createClientContext(${pageConfig});`,
        `mountInteractivePage(Page, { locale: context.locale, t: context.t, href: context.href }, context, document.getElementById("__interactive-root"));`,
        ""
      ].join("\n"));
    }

    if (page.usedIslands?.size) {
      fs.mkdirSync(dir, { recursive: true });
      const entries = [...page.usedIslands];
      const imports = entries.map(([name, source], i) => source === "page"
        ? `import { ${name} as i${i} } from ${JSON.stringify(importPath(dir, page.file))};`
        : `import i${i} from ${JSON.stringify(importPath(dir, islands[name].file))};`);
      fs.writeFileSync(path.join(dir, "islands.js"), [
        `import { mountIslands } from ${JSON.stringify(`${runtime}/islands.js`)};`,
        ...imports,
        `mountIslands({ ${entries.map(([name], i) => `${JSON.stringify(name)}: i${i}`).join(", ")} }, ${pageConfig});`,
        ""
      ].join("\n"));
    }
  }
}

/**
 * Sync the generated output directory with the freshly rendered files. Everything
 * is rendered in memory first, so a failed render never touches the directory.
 * Only files whose content changed are written, which keeps dev reloads minimal.
 */
function syncDirectory(target, files) {
  const writtenFiles = [];
  const keep = new Set();
  for (const [relative, content] of files) {
    const destination = path.join(target, relative);
    keep.add(path.resolve(destination));
    if (fs.existsSync(destination) && fs.readFileSync(destination, "utf8") === content) continue;
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, content);
    writtenFiles.push(destination);
  }
  if (fs.existsSync(target)) {
    (function prune(dir) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) { prune(file); if (!fs.readdirSync(file).length) fs.rmdirSync(file); }
        else if (!keep.has(path.resolve(file))) fs.rmSync(file);
      }
    })(target);
  }
  return writtenFiles;
}

/**
 * Render every page for every locale into <root>/.htmlmize/pages/**.html and
 * write the browser entries Vite will bundle. Nothing is written until every
 * page rendered successfully.
 */
export async function generatePages(site, { command = "build" } = {}) {
  const { config, dirs, root } = site;
  const compileOptions = { root, cacheDir: dirs.cache, alias: config.alias };
  clearCache(dirs.cache);

  const pages = [];
  for (const entry of discoverPages(site)) {
    const ns = await compileModule(entry.file, { ...compileOptions, namespace: true });
    const name = path.relative(root, entry.file);
    if (typeof ns.default !== "function") throw new Error(`${name} must export a default component function.`);
    const translations = ns.getTranslations ?? ["common"];
    if (!Array.isArray(translations) || translations.some(item => typeof item !== "string")) {
      throw new Error(`${name}: getTranslations must be an array of namespace names, e.g. ["common"].`);
    }
    const mode = assertTranslationMode(ns.translations ?? config.translations, name);
    pages.push({
      ...entry, id: pageId(entry.slug), ns, render: ns.default, translations, mode,
      // "compile" replaces t("key") while bundling, which only happens in `build`.
      // The dev server shares one module across locales, so it uses the inline dictionary.
      clientMode: mode === "compile" && command === "serve" ? "inline" : mode,
      interactive: ns.rendering === "interactive", usedIslands: new Map()
    });
  }

  const islands = await loadIslands(site);
  const islandComponents = Object.fromEntries(Object.entries(islands).map(([name, { component }]) => [name, component]));
  const entryUrl = (page, file) => `/${posix(path.relative(root, dirs.entries))}/${page.id}/${file}`;
  const favicon = config.favicon === false ? null
    : config.favicon ?? (fs.existsSync(path.join(dirs.public, "favicon.ico")) ? "/favicon.ico" : null);

  const sitemapEntries = [];
  const outputs = []; // { relative, html }
  const i18nFiles = []; // [relative, content] for translations: "external"
  const compilePages = []; // pages whose browser code is compiled per locale
  const clientDictionaries = {}; // locale -> every key the browser code might use
  const multiLocale = config.locales.length > 1;

  for (const locale of config.locales) {
    const dir = config.rtlLocales.includes(locale) ? "rtl" : "ltr";

    for (const page of pages) {
      const dictionary = loadTranslations(root, locale, page.translations, { strict: config.strictTranslations });
      const t = createTranslator(locale, dictionary, config.strictTranslations);
      const canonical = new URL(urlFor(config, locale, page.slug), config.siteUrl).href;
      const localeAlternates = multiLocale
        ? config.locales.map(code => ({ locale: code, url: new URL(urlFor(config, code, page.slug), config.siteUrl).href }))
        : [];
      const xDefault = multiLocale ? new URL(urlFor(config, config.defaultLocale, page.slug), config.siteUrl).href : "";

      const ctx = createContext({
        locale, dir, t, slug: page.slug,
        interactiveSSR: page.interactive,
        href: slug => urlFor(config, locale, slug),
        siteName: config.siteName,
        siteUrl: config.siteUrl,
        defaultImage: config.seo.defaultImage,
        defaultRobots: config.seo.robots,
        canonical, localeAlternates, xDefault,
        islands: islandComponents, usedIslands: new Map(), pageExports: page.ns
      });

      // Pages that don't use <Seo> can still control their sitemap entry:
      //   export const sitemap = false;   or   { lastmod, changefreq, priority }
      if (page.ns.sitemap === false) ctx.page = { ...ctx.page, sitemap: false };
      else if (page.ns.sitemap && typeof page.ns.sitemap === "object") ctx.page = { ...ctx.page, ...page.ns.sitemap };

      let body;
      try {
        body = await withContext(ctx, async () => {
          const props = { locale, t, href: ctx.href };
          const renderPage = async () => renderNode(await page.render(props));
          const html = page.interactive
            ? await withHookAdapter(createServerHookAdapter(), renderPage)
            : await renderPage();
          return html;
        });
      } catch (error) {
        throw new Error(`Rendering "${page.slug || "index"}" for locale "${locale}" failed: ${error.message}`, { cause: error });
      }
      for (const [name, source] of ctx.usedIslands) page.usedIslands.set(name, source);

      const meta = ctx.page;
      const indexable = meta.sitemap !== false && !meta.noindex &&
        !String(meta.robots || "").toLowerCase().includes("noindex");
      if (config.sitemap.enabled && indexable) {
        sitemapEntries.push({
          url: canonical,
          alternates: localeAlternates,
          xDefault,
          lastmod: meta.lastmod || null,
          changefreq: meta.changefreq || config.sitemap.changefreq || null,
          priority: Number.isFinite(meta.priority) ? Math.min(1, Math.max(0, meta.priority)) : undefined
        });
      }

      // Only code that runs t() in the browser needs the dictionary: interactive pages and
      // islands re-render there. (Extracted handlers and <Script> are self-contained; a page whose
      // own script reads window.APP_LOCALES opts in with `export const clientTranslations = true`.)
      const needsClientT = page.interactive || ctx.usedIslands.size > 0 || page.ns.clientTranslations === true;
      let dictionaryHtml = "";
      if (needsClientT) {
        Object.assign(clientDictionaries[locale] ??= {}, dictionary);
        const hasKeys = Object.keys(dictionary).length > 0;
        if (page.clientMode === "inline" && hasKeys) {
          dictionaryHtml = dictionaryScript(locale, dictionary);
        } else if (page.clientMode === "external" && hasKeys) {
          const external = externalDictionary(locale, page.id, dictionary);
          i18nFiles.push([external.file, external.content]);
          dictionaryHtml = external.tag;
        }
      }

      // <Seo> is optional: a page can use its own SEO component, or <Head>, or nothing.
      // The two basic meta tags are added unless the page supplies its own.
      const ownHead = ctx.head.join("\n");
      const head = [
        /charset\s*=/i.test(ownHead) ? "" : '<meta charset="UTF-8">',
        /name\s*=\s*["']?viewport/i.test(ownHead) ? "" : '<meta name="viewport" content="width=device-width, initial-scale=1">',
        ctx.seoHtml,
        ...ctx.head,
        favicon ? `<link rel="icon" href="${escapeHtml(favicon)}" sizes="any">` : "",
        ...config.stylesheets.map(href => `<link rel="stylesheet" href="${escapeHtml(href)}">`),
        dictionaryHtml
      ].filter(Boolean).join("\n");

      const scripts = [
        page.interactive ? "" : handlersScript(ctx),
        ...ctx.scripts,
        page.interactive ? `<script type="module" src="${entryUrl(page, "page.js")}"></script>` : "",
        ctx.usedIslands.size ? `<script type="module" src="${entryUrl(page, "islands.js")}"></script>` : ""
      ].filter(Boolean).join("\n");

      const pageBody = page.interactive
        ? `<div id="__interactive-root" data-interactive-page="${escapeHtml(page.id)}">${body}</div>`
        : body;

      const html = `<!doctype html>\n<html lang="${locale}" dir="${dir}">\n<head>\n${head}\n</head>\n<body>\n${pageBody}\n${scripts}\n</body>\n</html>`;
      const relative = locale === config.defaultLocale ? `${page.slug || "index"}.html` : path.join(locale, `${page.slug || "index"}.html`);
      outputs.push({ relative, html, locale });
      if (needsClientT && page.clientMode === "compile") compilePages.push({ locale, pageId: page.id, relative, dictionary });
    }
  }

  if (config.cleanUrls) {
    // /blog and /blog/post can't both be files-without-extension: "blog" would be a file and a folder.
    const names = new Set(outputs.map(item => item.relative.replace(/\.html$/, "").split(path.sep).join("/")));
    for (const name of names) {
      const parts = name.split("/");
      for (let i = 1; i < parts.length; i++) {
        const folder = parts.slice(0, i).join("/");
        if (names.has(folder)) {
          throw new Error(`cleanUrls: "${folder}" would be both a page and a folder (because of "${name}"). Move the page to pages/${folder}/index.jsx.`);
        }
      }
    }
  }

  writeEntries(site, pages, islands);
  const files = outputs.map(({ relative, html }) => [relative, html]);
  files.push(["sitemap-manifest.json", JSON.stringify(sitemapEntries, null, 2)]);
  const writtenFiles = syncDirectory(dirs.generated, files);
  syncDirectory(dirs.i18n, i18nFiles);

  return {
    pages: pages.length, locales: config.locales.length, sitemapUrls: sitemapEntries.length,
    written: writtenFiles.length,
    files: writtenFiles.filter(file => file.endsWith(".html")),
    localeOutputs: Object.fromEntries(config.locales.map(code => [code, outputs.filter(item => item.locale === code).map(item => item.relative)])),
    compile: compilePages.length ? { pages: compilePages, dictionaries: clientDictionaries } : null
  };
}
