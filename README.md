# htmlmize

**Build lightweight, optimized static HTML websites with JSX, using familiar React and Next.js Pages Router conventions.**

htmlmize is a static HTML generator. You write pages with JSX components, reusable layouts and hooks. htmlmize renders them to HTML at build time, without shipping React or Next.js to the browser.

When a page needs interactivity, you switch it on for that page (or for a single component) and only that code is sent to the browser.

**Requirements:** Node.js 20.19 or newer.

## Contents

- [htmlmize](#htmlmize)
  - [Contents](#contents)
  - [Why htmlmize?](#why-htmlmize)
  - [Performance comparison: htmlmize vs Next.js](#performance-comparison-htmlmize-vs-nextjs)
    - [Browser resources](#browser-resources)
    - [Loading timings](#loading-timings)
    - [Why is it smaller?](#why-is-it-smaller)
  - [Installation and quick start](#installation-and-quick-start)
    - [Building multiple websites](#building-multiple-websites)
  - [How it works](#how-it-works)
  - [Creating pages](#creating-pages)
    - [A simple page](#a-simple-page)
    - [Importing components](#importing-components)
  - [React-like hooks and interactive pages](#react-like-hooks-and-interactive-pages)
    - [Static pages](#static-pages)
    - [Interactive pages](#interactive-pages)
  - [Islands architecture](#islands-architecture)
  - [TypeScript and npm packages](#typescript-and-npm-packages)
    - [Using npm packages (lodash, date-fns, ...)](#using-npm-packages-lodash-date-fns-)
  - [Translations and multilingual websites](#translations-and-multilingual-websites)
    - [Translation files](#translation-files)
    - [How the browser gets translations](#how-the-browser-gets-translations)
      - [compile](#compile)
  - [SEO and document head](#seo-and-document-head)
    - [`Seo`](#seo)
    - [Your own SEO](#your-own-seo)
    - [Other helpers](#other-helpers)
  - [HTML, CSS and JavaScript optimization](#html-css-and-javascript-optimization)
    - [HTML minification](#html-minification)
    - [Inline CSS and JavaScript](#inline-css-and-javascript)
    - [CSS trimming](#css-trimming)
    - [JavaScript trimming](#javascript-trimming)
  - [Configuration](#configuration)
    - [Tailwind CSS](#tailwind-css)
  - [CLI reference](#cli-reference)
  - [Deployment](#deployment)
    - [Extensionless URLs](#extensionless-urls)
  - [Limitations](#limitations)
  - [Dependencies](#dependencies)
  - [License](#license)
  - [Links](#links)

## Why htmlmize?

- **Familiar JSX development:** components, props, hooks and reusable layouts.
- **No React or Next.js runtime:** generated sites don't need either in the browser.
- **Optimized HTML:** build-time rendering, HTML minification and optional CSS/JS inlining.
- **Selective interactivity:** `useState`, `useEffect`, `useRef`, `useMemo` and `useCallback`, on the pages or components that need them.
- **Small client bundles:** Vite (Rolldown) and esbuild handle bundling, tree-shaking and minification.
- **Multilingual websites:** built-in translations, locale-aware URLs and four ways to deliver dictionaries.
- **Flexible deployment:** plain static files for Nginx, Apache, CDNs and Cloudflare.
- **Small footprint:** Vite, esbuild and html-minifier-terser, plus Tailwind CSS if you want it.

## Performance comparison: htmlmize vs Next.js

htmlmize aims to reduce the JavaScript a browser has to download and run. To show the difference, we measured the browser resources loaded by one locally hosted Next.js page and an equivalent htmlmize page, using Playwright and Chromium with caching disabled and service workers bypassed.

### Browser resources

| Metric | Next.js | htmlmize |
|---|---:|---:|
| HTML transferred | 1.58 KB | 1.43 KB |
| JavaScript files | 7 | 2 |
| JavaScript decoded | 371.49 KB | 11.42 KB |
| JavaScript compressed | 117.09 KB | 5.10 KB |
| JavaScript transferred | 119.14 KB | 5.69 KB |
| CSS files | 1 | 1 |
| CSS decoded | 13.78 KB | 13.97 KB |
| CSS compressed | 3.66 KB | 3.58 KB |
| CSS transferred | 3.96 KB | 3.88 KB |
| **Total JS + CSS decoded** | **385.27 KB** | **25.39 KB** |
| **Total JS + CSS compressed** | **120.75 KB** | **8.69 KB** |
| **Total JS + CSS transferred** | **123.10 KB** | **9.56 KB** |

In this test htmlmize transferred about **92%** less JavaScript and CSS combined (95% less JavaScript alone, 7 files down to 2). CSS was about the same on both sides, so the difference is almost entirely JavaScript.

### Loading timings

| Timing metric | Next.js | htmlmize |
|---|---:|---:|
| Navigation duration | 74.70 ms | 57.60 ms |
| DOM Interactive | 20.50 ms | 24.80 ms |
| DOM Content Loaded | 73.60 ms | 57.40 ms |
| Load event | 74.70 ms | 57.60 ms |

These are single local runs on localhost, so the differences are small and noisy. Treat them as "not slower", not as a speed claim.

> **About these numbers.** They come from one page on one machine. A Next.js app with different dependencies, or an htmlmize page with heavy interactivity, would give different results. Source code is available here (https://github.com/hogagatech/htmlmize/tree/main/templates/compare) for your reproduction.

### Why is it smaller?

**Next.js** ships the chunks its browser runtime needs: framework and routing code, plus hydration for interactive components.

**htmlmize** renders the HTML at build time and ships no framework. A static page ships no JavaScript at all (or a few lines for `onClick` handlers). An interactive page ships only its own code and a small rendering runtime (about 8 KB, 3.6 KB gzipped).

Actual results depend on your application, dependencies, page complexity and build configuration.

---

## Installation and quick start

```bash
npx htmlmize create my-website
cd my-website
npm install
npm run dev
```

Build for production, then preview the result:

```bash
npm run build      # output goes to dist/
npm run preview
```

Add `.htmlmize` and `dist` to `.gitignore` (the starter template already does). `.htmlmize/` holds generated pages and caches.

### Building multiple websites

Use `--root` to run any command against another project directory, for example from a monorepo:

```bash
npx htmlmize build --root apps/app1
npx htmlmize build --root apps/app2
```

Each app keeps its own `site.config.js`, pages and `dist/`. Install htmlmize once in the workspace root.

---

## How it works

1. **Write JSX pages.** Components, props and hooks, in `pages/` and `components/`.
2. **Build-time rendering.** htmlmize renders each page for each locale into HTML.
3. **Client bundling.** Vite bundles the JavaScript that interactive pages and islands need.
4. **HTML optimization.** The HTML is minified. CSS and JavaScript can optionally be inlined or trimmed.
5. **Static deployment.** `dist/` is plain files that any static host can serve.

Static pages need no client-side runtime. Interactive pages receive only the code their features require.

---

## Creating pages

```text
pages/
  index.jsx
  about.jsx
  blog/
    index.jsx
    post.jsx
components/
  Navbar.jsx
  Footer.jsx
islands/
  Counter.jsx
public/
  favicon.ico
  images/
locales/
  en/ common.json  home.json
  fr/ common.json  home.json
css/
  styles.css
site.config.js
```

| Source | Output |
|---|---|
| `pages/index.jsx` | `/index.html` |
| `pages/about.jsx` | `/about.html` |
| `pages/blog/index.jsx` | `/blog/index.html` |
| `pages/blog/post.jsx` | `/blog/post.html` |

Files and folders starting with `_` or `.` are ignored. Both `.jsx` and `.js` files work (JSX is allowed in both). With several locales, non-default locales are written under `/<locale>/` (for example `/fr/about.html`).

### A simple page

```jsx
import Navbar from "/components/Navbar.jsx";
import Footer from "/components/Footer.jsx";

export default function Home() {
  return (
    <>
      <Navbar />
      <main>
        <h1>Welcome to my website</h1>
        <p>Built with htmlmize.</p>
      </main>
      <Footer />
    </>
  );
}
```

Pages receive `{ t, href, locale }` as props. HTML attributes work the usual way, and both `class` and `className` are accepted.

### Importing components

Relative, root-relative and alias imports all work, in both the build-time render and the browser bundle:

```jsx
import Navbar from "../components/Navbar.jsx";   // relative
import Navbar from "/components/Navbar.jsx";     // project-root-relative
import Navbar from "@/components/Navbar.jsx";    // alias (configured in site.config.js)
```

Always include the file extension.

---

## React-like hooks and interactive pages

Import hooks from `htmlmize`:

```jsx
import { useState, useEffect, useRef, useMemo, useCallback } from "htmlmize";
```

These five hooks are supported. Every component keeps its own hook state, so a child that appears or disappears never affects another component. When a list of the same component can change, give each item a `key` (`<Row key={id} />`) so state stays with the right item. Others (`useReducer`, `useContext`, `useLayoutEffect`, `useId`, ...) are not.

### Static pages

By default a page is rendered to static HTML and ships no JavaScript. Static pages can use `onClick` and other `on*` handlers. They are copied into one small inline script, so a handler must be **self-contained**: it cannot use variables or imports from the page file.

```jsx
<button onClick={() => alert("Hello")}>Say hello</button>   // fine
```

### Interactive pages

When a page needs state, declare:

```jsx
import { useState } from "htmlmize";

export const rendering = "interactive";

export default function Counter() {
  const [count, setCount] = useState(0);
  return (
    <div>
      <h2>Count: {count}</h2>
      <button onClick={() => setCount(count + 1)}>Increment</button>
    </div>
  );
}
```

htmlmize renders the page to HTML at build time, so the content is visible before any JavaScript loads. In the browser, the page is rendered again on every state change using `innerHTML`, and keyboard focus and caret position are restored. There is no virtual DOM.

---

## Islands architecture

You don't have to make a whole page interactive for one stateful component. Put it in `islands/` and place it in a static page:

```jsx
// islands/Counter.jsx
import { useState } from "htmlmize";

export default function Counter({ initial = 0 }) {
  const [count, setCount] = useState(initial);
  return <button onClick={() => setCount(count + 1)}>Clicked {count} times</button>;
}
```

```jsx
// pages/index.jsx
import { Island } from "htmlmize";

export default function Home() {
  return (
    <main>
      <h1>My static website</h1>
      <Island component="Counter" props={{ initial: 0 }} />
    </main>
  );
}
```

A component exported from the page file works too: `<Island component={LocalCounter} />`.

Rules: island `props` must be JSON-serializable. Islands receive only their `props`, so inside an island use `const { t } = useSite()` for translations. `<Island>` can't be used inside an interactive page (the whole page is already interactive) and islands can't be nested.

---

## TypeScript and npm packages

JavaScript is the default. TypeScript is optional and works anywhere JSX/JS works: `pages/`, `components/`, `islands/`, helper modules and even `site.config.ts`. Mix `.js`, `.jsx`, `.ts` and `.tsx` freely.

```bash
npx htmlmize create my-website --ts     # TypeScript starter (tsconfig.json, typed pages, `npm run typecheck`)
```

To add TypeScript to an existing project, rename files to `.tsx` or `.ts` and add a `tsconfig.json` (copy the one from the `--ts` starter). htmlmize **strips types but does not type-check** (esbuild does the build, which keeps it fast), so run `npm run typecheck` (`tsc --noEmit`) in CI or your editor.

```tsx
import { Seo, useState, type PageProps } from "htmlmize";

export default function Contact({ t, href }: PageProps) {
  const [message, setMessage] = useState<string>("");
  ...
}
```

Types for `PageProps`, `Translate`, `Href`, the hooks, `Seo`, `Island` and `defineConfig` ship with the package. In TypeScript files write the extension of the target file (`"../components/Navbar.tsx"`) or leave it out (`"../components/Navbar"`). The `@/` alias type-checks through `paths` in `tsconfig.json`. A root-relative import such as `"/components/Navbar.tsx"` builds fine but `tsc` cannot resolve it, so prefer `@/` in TypeScript projects. `tsconfig.json` `paths` are also honoured by the build.

### Using npm packages (lodash, date-fns, ...)

Any npm package that works in the environment where the code runs can be used:

- In **static pages and components** the code runs at build time in Node, so any package works. Nothing is shipped to the browser.
- In **interactive pages and islands** the code also runs in the browser. Vite bundles the package into that page's JavaScript and tree-shakes it, so prefer ESM builds (`lodash-es`, or `import sortBy from "lodash/sortBy.js"`) over `import _ from "lodash"` to keep the bundle small. Packages that need Node APIs (`fs`, `path`) will not work there.

Install them in your own project (`npm i lodash-es`); no htmlmize configuration is needed.

## Translations and multilingual websites

Declare the namespaces a page needs. The default is `["common"]`.

```jsx
export const getTranslations = ["common", "home"];

export default function Home({ t, href, locale }) {
  return (
    <main>
      <h1>{t("welcome")}</h1>
      <a href={href("about")}>{t("about")}</a>
    </main>
  );
}
```

`t` and the locale-aware `href` are passed to every page. `href("about")` and `href("/about")` both give `/about.html` (or `/fr/about.html`).

### Translation files

```text
locales/
  en/ common.json  home.json
  fr/ common.json  home.json
```

```json
{
  "welcome": "Welcome to our website",
  "greeting": "Hello, {{name}}!"
}
```

```jsx
t("greeting", { name: "John" })
```

Keys are flat strings (`"nav.home"` is just a key containing a dot). Set `strictTranslations: true` to make a missing key a build error instead of showing the key.

### How the browser gets translations

In the generated HTML, `t()` is already resolved. Only **interactive pages and islands** call `t()` again in the browser (when state changes), so only they need the text there. Choose how it arrives with `translations` in `site.config.js`, or per page with `export const translations = "..."`:

| Mode | What ships | Best for |
|---|---|---|
| `inline` (default) | `<script>window.APP_LOCALES...</script>` in the page | small dictionaries |
| `external` | one cacheable file per page and locale: `/fr/t-<page>.js?v=<hash>` | large dictionaries |
| `compile` | nothing: `t("key")` is replaced with the text while bundling | smallest bundles |
| `none` | nothing | pages that never call `t()` in the browser |

Nothing is emitted for pages without browser code, or when a dictionary is empty. `htmlmize dev` always uses inline dictionaries. With `--inline-js`, `external` files are inlined into the pages.

#### compile

```js
translations: "compile"
```

Each literal `t("welcome")` becomes the translated string. The browser code is built once per locale, so build time grows with the number of locales.

Computed keys are supported too:

```jsx
t(item.key)         // keys in a list, in state, or passed from a parent page
t(error)
t("nav." + tab)     // matches every key starting with "nav."
```

For these, htmlmize collects the string literals from the pages that use the module and every project file they import (including `.json`), and bakes a small lookup table into that module. The build prints what it found, for example:

```text
pages/home.jsx:21  t(item.key)  ->  4 key(s): iso_Title, ...
```

Limits:

- A key that only exists at runtime (text from an API response, props from outside your files) can't be found. The browser logs a warning and shows the raw key. Use `translations: "inline"` or `"external"` on that page.
- If the source gives no candidate key at all, the page falls back to the inline dictionary and the build says so.
- Keys must be unique across the namespaces a page loads.
- Calls through another name (`const tr = t; tr("x")`) aren't detected.

For a static page whose own `<Script>` reads `window.APP_LOCALES`, add `export const clientTranslations = true;`.

---

## SEO and document head

Everything in `<head>` is optional. Use htmlmize's `Seo` component, your own component, or nothing.

### `Seo`

```jsx
import { Seo } from "htmlmize";

<Seo title="My Website" description="A lightweight site built with htmlmize." />
```

It writes the title, description, robots, canonical URL, hreflang alternates, Open Graph and Twitter tags, and optional JSON-LD. Props: `title`, `description`, `keywords`, `image`, `imageAlt`, `type`, `robots`, `noindex`, `structuredData`, and the sitemap fields `sitemap` (`false` to omit the page), `lastmod`, `changefreq`, `priority`.

### Your own SEO

If a page doesn't use `Seo`, htmlmize adds no SEO tags. Put whatever you want in the head with `Head`, from a component or directly in a page:

```jsx
import { Head, useSite } from "htmlmize";

export default function MySeo({ title }) {
  const { canonical, locale, siteName, siteUrl, localeAlternates } = useSite();
  return (
    <Head>
      <title>{title}</title>
      <link rel="canonical" href={canonical} />
    </Head>
  );
}
```

Every page gets `<meta charset>` and `<meta name="viewport">` by default. Provide your own in `Head` and the default is skipped. Remember to add a `<title>`.

Pages without `Seo` are still listed in the sitemap. Control that from the page:

```jsx
export const sitemap = false;                                  // leave this page out
export const sitemap = { lastmod: "2026-01-01", priority: 0.8 };
```

### Other helpers

| API | Purpose |
|---|---|
| `Seo` | page SEO tags |
| `Head` | put elements in `<head>` |
| `Script` | add a script to the end of `<body>` (inline function, string, or `src`) |
| `Island` | interactive component inside a static page |
| `useSite` | site context: `locale`, `canonical`, `siteName`, `siteUrl`, `localeAlternates`, ... |
| `defineConfig` | typed-friendly config helper |
| `useState`, `useEffect`, `useRef`, `useMemo`, `useCallback` | hooks |
| `h`, `Fragment`, `raw`, `escapeHtml` | element creation and raw HTML |

---

## HTML, CSS and JavaScript optimization

### HTML minification

```js
build: { minifyHtml: true }
```

### Inline CSS and JavaScript

```bash
htmlmize build --inline-css --inline-js
```

This removes requests and suits standalone pages. For large sites, external files cache better.

### CSS trimming

```js
trimCss: true       // or: htmlmize build --trim-css
```

Removes CSS rules whose class or id appears nowhere in the built HTML or JavaScript, and unused `@keyframes`. It runs on the final CSS, so generated Tailwind CSS is trimmed too. It is conservative: tag selectors, `@font-face`, `@property` and nested rules are kept, and a class built like `"btn-" + kind` keeps every `btn-*` rule. For classes that only appear in data, add a safelist:

```js
trimSafelist: ["active", "is-open", "btn-*", /^theme-/]
```

### JavaScript trimming

```js
trimJs: true
```

Replaces `Seo`, `Head`, `Script` and `Island` with no-ops in the browser bundles. They only produce build-time output, but interactive pages import them. Vite already minifies and tree-shakes, so this removes only that server-only code (about 2 KB).

---

## Configuration

Configuration lives in `site.config.js`:

```js
import { defineConfig } from "htmlmize";

export default defineConfig({
  siteName: "My Website",
  siteUrl: "https://example.com",

  defaultLocale: "en",
  locales: ["en", "es", "fr"],
  rtlLocales: [],

  stylesheets: ["/css/styles.css"],
  alias: { "@": "." },

  sitemap: { enabled: true, path: "sitemap.xml" },
  seo: { defaultImage: "/images/og-image.png" },

  build: { minifyHtml: true, inlineCss: false, inlineJs: false },

  cleanUrls: false,

  translations: "inline",
  strictTranslations: false,

  trimCss: false,
  trimJs: false,

  styleEngine: "css"
});
```

| Option | Description |
|---|---|
| `siteName`, `siteUrl` | name and base URL (used for canonical URLs and the sitemap) |
| `defaultLocale`, `locales`, `rtlLocales` | languages; RTL locales get `dir="rtl"` |
| `stylesheets` | global stylesheets linked in every page (default `/css/styles.css`, or `/css/tailwind.css` with Tailwind) |
| `alias` | import aliases |
| `sitemap` | `{ enabled, path }` |
| `seo` | defaults for `Seo`: `defaultImage`, `robots` (a string such as `"index,follow"`) |
| `favicon` | path to the icon; `false` to disable (`public/favicon.ico` is detected automatically) |
| `build` | `minifyHtml`, `inlineCss`, `inlineJs` |
| `cleanUrls` | extensionless URLs (`/about` instead of `/about.html`); see [Extensionless URLs](#extensionless-urls). Default `false` |
| `translations`, `strictTranslations` | translation delivery mode, strict key checking |
| `trimCss`, `trimJs`, `trimSafelist` | extra trimming (all off by default) |
| `styleEngine` | `"css"` or `"tailwind"` |
| `vite` | extra Vite config, merged into the one htmlmize uses |

### Tailwind CSS

Tailwind CSS v4 is included with htmlmize, so there is nothing extra to install. Turn it on:

```js
styleEngine: "tailwind"
```

and link `css/tailwind.css` (the starter template includes it, and it is the default stylesheet when `styleEngine` is `"tailwind"`):

```css
@import "tailwindcss";
@import "./styles.css";

@source "../pages";
@source "../components";
@source "../src";
```

If you set `stylesheets` yourself, list `/css/tailwind.css` there, otherwise it isn't linked.

---

## CLI reference

| Command | Description |
|---|---|
| `htmlmize create <dir>` | create a project from the starter template (`--ts` for TypeScript) |
| `htmlmize dev` | dev server with live reload |
| `htmlmize build` | production build into `dist/` |
| `htmlmize preview` | serve `dist/` locally |
| `htmlmize clean` | remove `.htmlmize/` and `dist/` |

| Option | Applies to | Description |
|---|---|---|
| `--root <dir>` | all | run against another project directory |
| `--port <n>`, `--host` | dev, preview | port, and expose on the network |
| `--inline-css`, `--inline-js` | build | inline stylesheets / scripts into the HTML |
| `--trim-css` | build | remove unused CSS rules |
| `--no-minify` | build | skip HTML minification |

A build writes into a staging folder and replaces `dist/` only when it succeeds, so a failed build never leaves you with a half-empty `dist/`.

---

## Deployment

`dist/` is plain files; no Node.js server is needed. Serve it from Nginx, Apache, shared hosting, S3-compatible storage, any CDN, Cloudflare Pages, or Cloudflare Workers static assets.

By default pages are written as `about.html`, and any static host serves them with the right `Content-Type`. Most hosts also offer a "clean URLs" option if you want `/about` to work.

Cloudflare Workers (`wrangler.jsonc`):

```jsonc
{
  "name": "my-website",
  "compatibility_date": "2026-01-01",
  "assets": { "directory": "./dist" }
}
```

To try the build locally: `npx serve dist`.

### Extensionless URLs

```js
cleanUrls: true
```

Pages are then written **without an extension** (`dist/about`, `dist/blog/post`) and every generated link, canonical URL, `href()` result and sitemap entry uses `/about` and `/blog/post`. `blog/index.jsx` becomes `/blog/` and the home page stays `/`. `htmlmize dev` and `htmlmize preview` serve these files as HTML for you.

Because the files have no extension, **your web server must send `Content-Type: text/html`** for them. For example:

Nginx:

```nginx
root /var/www/my-website/dist;
index index index.html;
default_type text/html;          # files without an extension

location / {
  try_files $uri $uri/ =404;
}
```

Apache (`.htaccess`):

```apache
DirectoryIndex index index.html
<FilesMatch "^[^.]+$">
  ForceType text/html
</FilesMatch>
```

Cloudflare Workers: static assets are typed by file extension, so wrap the asset fetch and set the header yourself (check how your setup serves extensionless files before relying on this):

```js
export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request);
    const { pathname } = new URL(request.url);
    const last = pathname.split("/").pop();
    if (response.ok && !last.includes(".")) {
      const headers = new Headers(response.headers);
      headers.set("Content-Type", "text/html; charset=utf-8");
      return new Response(response.body, { status: response.status, headers });
    }
    return response;
  }
};
```

A page and a folder can't share a name without an extension, so `pages/blog.jsx` together with `pages/blog/post.jsx` fails the build with a message. Move it to `pages/blog/index.jsx`. Direct links you write yourself (`<a href="/about.html">`) are not rewritten.

---

## Limitations

htmlmize is built for content-focused sites with light interactivity, not as a React replacement.

- Interactive pages use a simple renderer: the page is re-rendered with `innerHTML` on every state change. State inside uncontrolled elements (scroll position of inner containers, text selection, media playback, iframes) isn't preserved. Controlled inputs and keyboard focus are.
- Only five hooks are available, and no context, portals, suspense or React ecosystem libraries.
- No client-side routing or built-in data fetching: pages are generated at build time.
- Static-page event handlers must be self-contained, and island props must be JSON.

If you need the React ecosystem, server-side rendering, client-side routing or a virtual DOM, use React or Next.js.

## Dependencies

- [Vite](https://vite.dev/): development server and production bundling.
- [esbuild](https://esbuild.github.io/): JSX processing and minification.
- [html-minifier-terser](https://github.com/terser/html-minifier-terser): HTML minification.

[Tailwind CSS](https://tailwindcss.com/) v4 (`tailwindcss` and `@tailwindcss/vite`) is included and only used when `styleEngine` is `"tailwind"`.

## License

MIT. See [LICENSE](LICENSE).

## Links

- **npm:** https://www.npmjs.com/package/htmlmize
- **Repository:** https://github.com/hogagatech/htmlmize
- **Issues:** https://github.com/hogagatech/htmlmize/issues

**htmlmize: JSX in, optimized HTML out.**
