import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compileModule } from "./load.js";
import { assertTranslationMode } from "../integrations/translations.js";

export const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const RUNTIME_DIR = path.join(ENGINE_ROOT, "src", "runtime");
export const ENGINE_PACKAGE = JSON.parse(fs.readFileSync(path.join(ENGINE_ROOT, "package.json"), "utf8"));

const CONFIG_NAMES = ["site.config.js", "site.config.mjs", "site.config.ts"];
const LOCALE_CODE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*$/;

export const DEFAULT_ROBOTS = "index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1";

function assertBoolean(value, name) {
  if (typeof value !== "boolean") throw new Error(`site.config.js: ${name} must be true or false (got ${JSON.stringify(value)}).`);
  return value;
}

/** Fill in defaults and validate the values the engine relies on. */
export function normalizeConfig(input = {}) {
  const defaultLocale = input.defaultLocale ?? "en";
  const locales = input.locales?.length ? [...input.locales] : [defaultLocale];
  for (const locale of locales) {
    if (!LOCALE_CODE.test(locale)) throw new Error(`Invalid locale "${locale}" in site.config.js (use codes like "en" or "pt-BR").`);
  }
  if (!locales.includes(defaultLocale)) {
    throw new Error(`defaultLocale "${defaultLocale}" must be listed in locales (${locales.join(", ")}).`);
  }

  let siteUrl = input.siteUrl;
  if (!siteUrl) {
    console.warn('site.config.js has no siteUrl; canonical URLs and the sitemap will use "http://localhost". Set siteUrl before deploying.');
    siteUrl = "http://localhost";
  }
  try {
    new URL(siteUrl);
  } catch {
    throw new Error(`siteUrl must be an absolute URL such as "https://example.com" (got "${siteUrl}").`);
  }

  if (input.trimSafelist !== undefined && !Array.isArray(input.trimSafelist)) {
    throw new Error('site.config.js: trimSafelist must be an array of class/id names, "prefix-*" patterns or RegExp objects.');
  }

  const styleEngine = input.styleEngine ?? "css";
  return {
    siteName: "Website",
    ...input,
    siteUrl,
    defaultLocale,
    locales,
    rtlLocales: input.rtlLocales ?? [],
    styleEngine,
    stylesheets: input.stylesheets ?? [styleEngine === "tailwind" ? "/css/tailwind.css" : "/css/styles.css"],
    alias: { "@": ".", ...(input.alias ?? {}) },
    sitemap: { enabled: true, path: "sitemap.xml", ...(input.sitemap ?? {}) },
    seo: { defaultImage: "", robots: DEFAULT_ROBOTS, ...(input.seo ?? {}) },
    build: { minifyHtml: true, inlineCss: false, inlineJs: false, ...(input.build ?? {}) },
    strictTranslations: input.strictTranslations === true,
    cleanUrls: assertBoolean(input.cleanUrls ?? false, "cleanUrls"),
    trimCss: assertBoolean(input.trimCss ?? false, "trimCss"),
    trimJs: assertBoolean(input.trimJs ?? false, "trimJs"),
    trimSafelist: input.trimSafelist ?? [],
    translations: assertTranslationMode(input.translations ?? "inline", "site.config.js"),
    vite: input.vite ?? {}
  };
}

/**
 * Describe a project: where its folders are and what its site.config.js says.
 * Everything the engine writes lives in <root>/.htmlmize/ (never in public/ or src/).
 */
export async function createSite(root = process.cwd()) {
  root = path.resolve(root);
  const engineDir = path.join(root, ".htmlmize");
  const site = {
    root,
    dirs: {
      pages: path.join(root, "pages"),
      islands: path.join(root, "islands"),
      public: path.join(root, "public"),
      dist: path.join(root, "dist"),
      engine: engineDir,
      generated: path.join(engineDir, "pages"),
      entries: path.join(engineDir, "entries"),
      i18n: path.join(engineDir, "i18n"),
      cache: path.join(engineDir, "cache")
    },
    configFile: null,
    config: null,

    /** (Re)load site.config.js. */
    async reload() {
      site.configFile = CONFIG_NAMES.map(name => path.join(root, name)).find(file => fs.existsSync(file)) ?? null;
      let raw = {};
      if (site.configFile) {
        raw = await compileModule(site.configFile, { root, cacheDir: site.dirs.cache });
        if (typeof raw === "function") raw = await raw();
      } else {
        console.warn("No site.config.js found; using defaults.");
      }
      site.config = normalizeConfig(raw);
      return site;
    }
  };
  return site.reload();
}
