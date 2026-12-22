import { useSite, renderNode, attributesToString } from "../runtime/runtime.js";

/**
 * Page-level browser JavaScript, written right inside the page file.
 * The tag is moved to the end of <body>.
 *
 *   <Script>{() => { document.title += " ✓" }}</Script>      inline, from a function
 *   <Script>{`console.log("inline string")`}</Script>        inline, from a string
 *   <Script src="/src/main.js" type="module" />              Vite-bundled module
 *   <Script src="/js/legacy.js" defer />                     file from public/
 *
 * A function child is copied into the HTML as text, so it must be
 * self-contained: it cannot use imports or variables from the page file.
 * It runs in the browser, where `t()` is not available; read
 * window.APP_LOCALES[document.documentElement.lang] instead.
 */
export default function Script({ children, ...attributes }) {
  let code = "";
  if (typeof children === "function") code = `(${children.toString()})();`;
  else if (children != null) code = renderNode(children, { escape: false });
  code = code.replace(/<\/script/gi, "<\\/script");

  useSite().scripts.push(`<script${attributesToString(attributes)}>${code}</script>`);
  return null;
}
