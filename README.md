# htmlmize

Write pages as JSX, get static HTML. No React, no Next.js. Dependencies: `vite`, `esbuild`, `html-minifier-terser` only.

## Quick start

```
npx htmlmize create my-website
cd my-website && npm install
npm run dev        # live reload
npm run build      # dist/
npx htmlmize build --root apps/app1 //to server multiple sites in one root
```

## CLI

| Command                                                 | What it does                       |
| ------------------------------------------------------- | ---------------------------------- |
| `htmlmize dev [--port n --host]`                        | Dev server with live reload        |
| `htmlmize build [--inline-css --inline-js --no-minify]` | Production build into `dist/`      |
| `htmlmize preview`                                      | Serve `dist/`                      |
| `htmlmize clean`                                        | Remove `.htmlmize/` and `dist/`    |
| `htmlmize create <dir>`                                 | New site from the starter template |

`--root <dir>` runs any command against another project directory.

## Project layout

```
pages/        one file per page (pages/blog/post.jsx -> /blog/post.html); _files are ignored
components/   shared components
islands/      optional global islands
public/       copied as-is
css/          stylesheets (listed in site.config.js)
locales/<lang>/<namespace>.json
site.config.js
```

Everything generated lives in `.htmlmize/` (git-ignore it).

## Imports (always write the extension)

```js
import Navbar from "../components/Navbar.jsx"; // relative
import Navbar from "/components/Navbar.jsx"; // root-relative (project root)
import Navbar from "@/components/Navbar.jsx"; // alias, set by `alias` in site.config.js
```

## site.config.js

`siteName`, `siteUrl`, `defaultLocale`, `locales`, `rtlLocales`, `stylesheets`, `alias` (default `{"@": "."}`), `sitemap {enabled, path}`, `seo {defaultImage, robots}`, `build {minifyHtml, inlineCss, inlineJs}`, `strictTranslations`, `translations` (see below), `trimCss`, `trimJs`, `trimSafelist` (see "Trimming"), `styleEngine` (`"css"` or `"tailwind"`, needs `tailwindcss @tailwindcss/vite`), `vite` (merged into the Vite config).

## Pages

```jsx
import { Seo } from "htmlmize";
export const getTranslations = ["common", "home"];   // default ["common"]
export default function Home({ t, href, locale }) { ... }
```

Props: `t(key, {name})` (`{{name}}` placeholders, flat keys), `href(slug)` (locale-aware), `locale`.

**Static pages** can use `onClick`/`on*` handlers; they are extracted into one small inline script.

**Interactive pages**: `export const rendering = "interactive"` and use `useState`, `useEffect`, `useRef`, `useMemo`, `useCallback` directly. Rendered at build time, then re-rendered in the browser (innerHTML re-render with focus restore, no diffing).

**Islands**: in a static page, `<Island component="Counter" props={{...}} />` (file `islands/Counter.jsx`) or `<Island component={Local} />` (a named export of the page). Props must be JSON-serializable.

## Components API (`import ... from "htmlmize"`)

`Seo`, `Head`, `Script`, `Island`, `useSite`, hooks, `h`, `Fragment`, `raw`, `escapeHtml`,  `defineConfig`.

## Trimming (`trimCss`, `trimJs`)

Both are `false` by default. Vite already minifies and tree-shakes; these two go a step further.

- **`trimCss: true`** removes CSS rules whose class or id appears nowhere in the built HTML or JavaScript (also unused `@keyframes`). It is conservative: tag selectors, `@font-face`, `@property`, native-nesting blocks and anything inside `:not()/:is()/:where()/:has()` are kept, and a class built like `"btn-" + kind` keeps every `btn-*` rule. Works on the final CSS, so Tailwind output is trimmed too. Also available as `htmlmize build --trim-css`.
- **`trimJs: true`** replaces `Seo`, `Head`, `Script` and `Island` with no-ops in the browser bundles. They only produce server output, but interactive pages import them. (Removes about 2 KB from a page that uses `Seo`.)
- **`trimSafelist: [...]`** classes/ids that must survive `trimCss` even though no file mentions them (for example classes added from data). Strings, `"prefix-*"`, or RegExp.

## Translations

Pages call `t("key")`; the text comes from `locales/<lang>/<namespace>.json` (flat keys, `{{name}}` placeholders). In the generated HTML `t()` is already resolved. Only **interactive pages and islands** call `t()` again in the browser (when state changes), so only they need the text there. Choose how it gets there with `translations` in `site.config.js`, or per page with `export const translations = "..."`:

| Mode | What ships | Good for |
|---|---|---|
| `"inline"` (default) | `<script>window.APP_LOCALES[locale]=...</script>` in the page | small dictionaries, no extra request |
| `"external"` | `<script src="/fr/t-<page>.js?v=hash">`, one file per page and locale, cached by the browser | large dictionaries |
| `"compile"` | nothing: every literal `t("key")` is replaced with that locale's text while bundling | smallest pages; works with plain English keys and no `locales/` folder |
| `"none"` | nothing | pages that never call `t()` in the browser |

Notes
- Nothing is emitted when the page has no client code, or when its dictionary is empty.
- Which namespaces a page uses: `export const getTranslations = ["common", "contact"]` (default `["common"]`).
- `"compile"` builds the browser code once per locale. `t("key")` becomes the text. A computed key such as `t(item.key)`, `t(error)` or `t("nav." + tab)` is resolved from the strings found in your source: the pages that use the module and every project file they import, including `.json` (so keys defined in a page and passed to a component as props are found) and a small lookup table is baked into that module; the build lists what it found. A prefix like `"nav." +` matches every key starting with `nav.`. Keys must be unique across namespaces. `htmlmize dev` always uses the inline dictionary.
  - A key that only arrives at runtime (fetched data, props from outside the project's files) can't be found; the browser logs a warning and shows the raw key. Use `translations: "inline"` for that page.
  - If nothing in the source can give a candidate key, the page falls back to the inline dictionary and the build says so.
- `--inline-js` also inlines the `"external"` files into the pages.
- A static page whose own `<Script>` reads `window.APP_LOCALES` opts in with `export const clientTranslations = true`.
