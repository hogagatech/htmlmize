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

`siteName`, `siteUrl`, `defaultLocale`, `locales`, `rtlLocales`, `stylesheets`, `alias` (default `{"@": "."}`), `sitemap {enabled, path}`, `seo {defaultImage, robots}`, `build {minifyHtml, inlineCss, inlineJs}`, `strictTranslations`, `styleEngine` (`"css"` or `"tailwind"`, needs `tailwindcss @tailwindcss/vite`), `vite` (merged into the Vite config).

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

`Seo`, `Head`, `Script`, `Island`, `useSite`, hooks, `h`, `Fragment`, `raw`, `escapeHtml`, `fileSizeToMb`, `formatDate`, `truncate`, `defineConfig`.

## Translations

Pages that ship browser code get their dictionary inlined as `window.APP_LOCALES[locale]`; pure static pages ship none.
