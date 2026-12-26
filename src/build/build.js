import fs from "node:fs";
import path from "node:path";
import { build as viteBuild } from "vite";
import { build as esbuild } from "esbuild";
import { minify } from "html-minifier-terser";
import { generatePages } from "./generate.js";
import { writeSitemap } from "./sitemap.js";
import { createViteConfig } from "../integrations/vite.js";
import { trimOutputCss } from "./trim.js";
import { dictionaryScript } from "../integrations/translations.js";

export function describeError(error) {
  if (!error) return "Unknown error";
  const messages = [];
  if (error.message) messages.push(error.message);
  for (const item of error.errors || []) {
    const location = item.location
      ? `${item.location.file || "unknown"}:${item.location.line || 0}:${item.location.column || 0}`
      : "";
    messages.push(`  ${location ? `${location}: ` : ""}${item.text || item.message || String(item)}`);
  }
  return messages.join("\n") || String(error);
}

async function stage(name, task) {
  try {
    return await task();
  } catch (error) {
    const wrapped = new Error(`${name} failed:\n${describeError(error)}`, { cause: error });
    wrapped.stage = name;
    throw wrapped;
  }
}

const isExternalUrl = url => /^(?:[a-z]+:)?\/\//i.test(url) || url.startsWith("data:");

function localAssetPath(dist, url) {
  if (!url || isExternalUrl(url) || url.startsWith("#")) return null;
  let pathname;
  try {
    pathname = decodeURIComponent(url.split("?")[0].split("#")[0]);
  } catch {
    throw new Error(`Invalid URL encoding in local asset path: ${url}`);
  }
  const file = path.resolve(dist, pathname.replace(/^\/+/, ""));
  if (!file.startsWith(dist + path.sep)) return null;
  return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}

async function replaceAsync(text, pattern, replacer) {
  const jobs = [];
  text.replace(pattern, (...args) => { jobs.push(replacer(...args)); return ""; });
  const results = await Promise.all(jobs);
  let index = 0;
  return text.replace(pattern, () => results[index++]);
}

function inlineStyles(dist, html, htmlFile) {
  return html.replace(/<link\b([^>]*?)href=(["'])([^"']+\.css(?:\?[^"']*)?)\2([^>]*)>/gi,
    (tag, _before, _quote, href) => {
      if (isExternalUrl(href)) return tag;
      const file = localAssetPath(dist, href);
      if (!file) throw new Error(`${path.relative(dist, htmlFile)} references a missing local stylesheet: ${href}`);
      return `<style>${fs.readFileSync(file, "utf8").replace(/<\/style/gi, "<\\/style")}</style>`;
    });
}

/**
 * Inline module scripts. A script that imports shared chunks (two pages using the
 * same runtime) is first bundled into one self-contained file with esbuild.
 */
async function inlineScripts(dist, html, htmlFile) {
  // The chunks are inlined, so the preload hints would only trigger useless downloads.
  html = html.replace(/<link\b[^>]*rel=(["'])modulepreload\1[^>]*>/gi, "");
  return replaceAsync(html, /<script\b([^>]*?)src=(["'])([^"']+\.js(?:\?[^"']*)?)\2([^>]*)><\/script>/gi,
    async (tag, before, _quote, src, after) => {
      const file = localAssetPath(dist, src);
      if (!file) {
        if (isExternalUrl(src)) return tag;
        throw new Error(`${path.relative(dist, htmlFile)} references a missing local script: ${src}`);
      }
      if (!/\btype=(["'])module\1/i.test(before + after)) {
        // generated dictionary (translations: "external"): a plain classic script
        if (!/\bdata-htmlmize-i18n\b/.test(before + after)) return tag;
        return `<script>${fs.readFileSync(file, "utf8").replace(/<\/script/gi, "<\\/script")}</script>`;
      }
      let js = fs.readFileSync(file, "utf8");
      if (/\bimport\s*(?:\(|[{*'"])/.test(js) || /\bfrom\s*["']/.test(js)) {
        const bundled = await esbuild({
          entryPoints: [file], bundle: true, write: false, format: "esm",
          platform: "browser", target: "es2020", minify: true, logLevel: "silent"
        });
        js = bundled.outputFiles[0].text;
      }
      return `<script type="module">${js.replace(/<\/script/gi, "<\\/script")}</script>`;
    });
}

async function processHtml(dist, file, { inlineCss, inlineJs, minifyHtml }) {
  let html = fs.readFileSync(file, "utf8");
  if (inlineCss) html = inlineStyles(dist, html, file);
  if (inlineJs) html = await inlineScripts(dist, html, file);
  if (minifyHtml) {
    html = await minify(html, {
      html5: true, collapseWhitespace: true, conservativeCollapse: true,
      removeComments: true, removeRedundantAttributes: true,
      removeScriptTypeAttributes: true, removeStyleLinkTypeAttributes: true,
      minifyCSS: true, minifyJS: true, removeOptionalTags: false,
      removeEmptyAttributes: false, removeAttributeQuotes: false, keepClosingSlash: true
    });
  }
  fs.writeFileSync(file, html);
}

function collectHtmlFiles(dir) {
  if (!fs.existsSync(dir)) throw new Error(`Build output directory was not created: ${dir}`);
  const files = [];
  (function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && entry.name.endsWith(".html")) files.push(file);
    }
  })(dir);
  if (!files.length) throw new Error(`No HTML pages were emitted into ${dir}. Check pages/ and site.config.js.`);
  return files.sort();
}

/**
 * Production build: generate pages, bundle with Vite, hoist the HTML to dist/,
 * optionally inline CSS/JS, minify the HTML and write the sitemap.
 */
export async function runBuild(site, options = {}) {
  const { dirs, root, config } = site;
  const inlineCss = options.inlineCss ?? config.build.inlineCss === true;
  const inlineJs = options.inlineJs ?? config.build.inlineJs === true;
  const minifyHtml = options.minifyHtml ?? config.build.minifyHtml !== false;
  const trimCss = options.trimCss ?? config.trimCss === true;
  const log = options.log ?? console.log;

  log("Generating static pages...");
  const generated = await stage("Page generation", () => generatePages(site, { command: "build" }));
  log(`Generated ${generated.pages} page(s) across ${generated.locales} locale(s).`);

  // Build into a staging folder and only replace dist/ once everything succeeded,
  // so a failed build never leaves you with a half-empty dist/.
  const out = path.join(dirs.engine, "out");
  const report = { fallbackFiles: new Map(), computed: [] };
  fs.rmSync(out, { recursive: true, force: true });

  if (!generated.compile) {
    log("Running Vite production build...");
    await stage("Vite production build", async () =>
      viteBuild(await createViteConfig(site, { command: "build", outDir: out })));
  } else {
    // translations: "compile" bakes each locale's text into the browser code, so the
    // bundle differs per locale and Vite runs once per locale.
    for (const locale of config.locales) {
      log(`Running Vite production build (${locale})...`);
      const localeOut = path.join(dirs.engine, `out-${locale}`);
      const input = Object.fromEntries(generated.localeOutputs[locale].map(relative => [
        relative.split(path.sep).join("/").replace(/\.html$/, ""), path.join(dirs.generated, relative)
      ]));
      await stage(`Vite production build (${locale})`, async () => {
        await viteBuild(await createViteConfig(site, {
          command: "build", outDir: localeOut, input,
          compile: { locale, dictionary: generated.compile.dictionaries[locale] ?? {}, report }
        }));
        fs.cpSync(localeOut, out, { recursive: true, force: true });
        fs.rmSync(localeOut, { recursive: true, force: true });
      });
    }
  }

  if (generated.compile && report.computed.length) {
    const unique = new Map();
    for (const call of report.computed) unique.set(`${call.file}:${call.line}:${call.snippet}`, call);
    log("  note: t() with a computed key was compiled using the keys found in your source:");
    for (const call of unique.values()) {
      const shown = call.keys.slice(0, 4).join(", ") + (call.keys.length > 4 ? ", ..." : "");
      log(`        ${call.file}${call.line ? `:${call.line}` : ""}  ${call.snippet}  ->  ${call.keys.length} key(s): ${shown}`);
    }
  }

  // Vite keeps each HTML input's path relative to the project root, so pages are
  // emitted to out/.htmlmize/pages/. Hoist them so dist/ mirrors the live URLs.
  await stage("Flattening generated HTML output", async () => {
    const emitted = path.join(out, path.relative(root, dirs.generated));
    if (fs.existsSync(emitted)) {
      fs.cpSync(emitted, out, { recursive: true, force: true });
      fs.rmSync(path.join(out, path.relative(root, dirs.engine).split(path.sep)[0]), { recursive: true, force: true });
    }
    // translations: "external" dictionaries (/<locale>/t-<page>.js)
    if (fs.existsSync(dirs.i18n)) fs.cpSync(dirs.i18n, out, { recursive: true, force: true });
  });

  // "compile" pages that still call t() with a dynamic key keep a runtime dictionary.
  if (generated.compile) {
    const fallbackNotes = new Map(); // page id -> [call descriptions]
    for (const page of generated.compile.pages) {
      if (!report.fallbackFiles.has(page.relative.split(path.sep).join("/"))) continue;
      if (!Object.keys(page.dictionary).length) continue; // nothing to translate
      const calls = fallbackNotes.get(page.pageId) ?? [];
      for (const call of report.fallbackFiles.get(page.relative.split(path.sep).join("/"))) {
        const where = `${call.file}${call.line ? `:${call.line}` : ""}  ${call.snippet}`;
        if (!calls.includes(where)) calls.push(where);
      }
      fallbackNotes.set(page.pageId, calls);
      const file = path.join(out, page.relative);
      const html = fs.readFileSync(file, "utf8");
      if (!html.includes("</head>")) throw new Error(`${page.relative} has no </head> to add the dictionary to.`);
      fs.writeFileSync(file, html.replace("</head>", () => `${dictionaryScript(page.locale, page.dictionary)}\n</head>`));
    }
    for (const [id, calls] of fallbackNotes) {
      log(`  note: page "${id}" keeps an inline dictionary (t() can't be compiled here):`);
      for (const call of calls) log(`        ${call}`);
    }
  }

  if (trimCss) {
    const lines = await stage("Trimming unused CSS", async () => trimOutputCss(out, { safelist: config.trimSafelist }));
    log(lines.length ? "Trimmed unused CSS:" : "Trimmed unused CSS: nothing to remove.");
    for (const line of lines) log(`  ${line}`);
  }

  const htmlFiles = collectHtmlFiles(out);
  log(`Post-processing ${htmlFiles.length} HTML page(s)...`);
  for (const file of htmlFiles) {
    await stage(`Post-processing ${path.relative(out, file)}`, () =>
      processHtml(out, file, { inlineCss, inlineJs, minifyHtml }));
  }

  if (inlineJs && fs.existsSync(dirs.i18n)) {
    // translations: "external" files were inlined into the pages, so they are not needed in dist/.
    for (const locale of fs.readdirSync(dirs.i18n)) {
      const folder = path.join(out, locale);
      for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
        if (/^t-.+\.js$/.test(name)) fs.rmSync(path.join(folder, name));
      }
    }
  }

  const sitemap = await stage("Sitemap generation", () =>
    writeSitemap(site, out, path.join(dirs.generated, "sitemap-manifest.json")));
  if (sitemap) log(`Generated ${path.relative(out, sitemap)}.`);

  if (config.cleanUrls) {
    // /about instead of /about.html: the files are written without an extension, so the
    // web server has to send Content-Type: text/html for them (see the README).
    for (const file of htmlFiles) fs.renameSync(file, file.slice(0, -".html".length));
  }

  await stage("Publishing to dist/", async () => {
    fs.rmSync(dirs.dist, { recursive: true, force: true });
    try {
      fs.renameSync(out, dirs.dist);
    } catch {
      // dist/ may be a mount point or on another device: copy instead.
      fs.mkdirSync(dirs.dist, { recursive: true });
      fs.cpSync(out, dirs.dist, { recursive: true });
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  for (const file of htmlFiles) {
    const shown = config.cleanUrls ? file.slice(0, -".html".length) : file;
    log(`  ${path.relative(root, path.join(dirs.dist, path.relative(out, shown)))}`);
  }
  log(`Build completed: ${htmlFiles.length} HTML page(s) in ${path.relative(process.cwd(), dirs.dist) || "dist"}.`);
  log(`trimCss: ${trimCss}; trimJs: ${config.trimJs}.`);
  log(`CSS inline: ${inlineCss}; JS inline: ${inlineJs}; HTML minification: ${minifyHtml}.`);
  return { htmlFiles: htmlFiles.length, dist: dirs.dist };
}
