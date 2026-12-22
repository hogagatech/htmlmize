import { useSite, raw, h } from "../runtime/runtime.js";
import { renderIsland } from "../runtime/islands.js";

/**
 * An island is an interactive component inside a static page. Use it by name
 * or by reference:
 *
 *   <Island component="Counter" props={{ start: 3 }} />      // islands/Counter.jsx
 *   <Island component={Toggle} props={{ title: "More" }} />  // `export function Toggle` in this page
 *
 * Hooks (useState, useEffect, ...) work inside the island, not in the page
 * function itself. The island is rendered to HTML at build time and made
 * interactive in the browser. `props` must be JSON-serializable. Inside an
 * island, useSite() and t() work as they do in the page.
 *
 * A name exported from the page file wins over islands/<name>.
 */
export default function Island({ component, props = {} }) {
  const ctx = useSite();
  if (ctx.interactiveSSR || ctx.clientRuntime) {
    throw new Error("<Island> is for static pages. An interactive page can already use hooks directly.");
  }
  const name = typeof component === "function" ? component.name : component;
  const pageExport = name !== "default" ? ctx.pageExports?.[name] : undefined;
  const isLocal = typeof pageExport === "function";
  const Component = isLocal ? pageExport : ctx.islands?.[name];
  if (!Component) {
    throw new Error(`Unknown island "${name}". Export it from the page file or create islands/${name}.jsx`);
  }
  ctx.usedIslands.set(name, isLocal ? "page" : "global");
  return h("div", { "data-island": name, "data-props": JSON.stringify(props) }, raw(renderIsland(Component, props)));
}
