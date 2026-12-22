// Islands: small interactive components inside an otherwise static page.
//
//   build time:  renderIsland()  renders the island's initial HTML
//   browser:     mountIslands()  brings every [data-island] element to life
//
// Browser-safe: no Node imports.

import { useSite, renderNode, withContextSync } from "./runtime.js";
import { createServerHookAdapter, withHookAdapter } from "./hooks.js";
import { createClientContext, mountComponent } from "./interactive-runtime.js";

// Islands mark their elements data-ih / data-ir so they never collide with the
// data-h markers a static page uses for its own handlers.
const ISLAND_ATTRS = { handlerAttr: "data-ih", refAttr: "data-ir" };

/** Build time: HTML for one island using its initial state (effects do not run). */
export function renderIsland(Component, props = {}) {
  const parent = useSite();
  if (parent.islandSSR) throw new Error("An <Island> cannot contain another <Island>.");
  const ctx = {
    ...parent,
    head: [], scripts: [], seoHtml: "", page: {}, handlers: [], refs: [],
    interactiveSSR: true, islandSSR: true, ...ISLAND_ATTRS
  };
  return withHookAdapter(createServerHookAdapter(), () =>
    withContextSync(ctx, () => renderNode(Component(props)))
  );
}

/** Browser: mount every <div data-island="Name" data-props="{...}"> found on the page. */
export function mountIslands(registry, pageConfig) {
  const siteContext = createClientContext(pageConfig);
  document.querySelectorAll("[data-island]").forEach(element => {
    const name = element.dataset.island;
    const component = registry[name];
    if (!component) return console.error(`Unknown island "${name}"`);
    let props = {};
    try { props = JSON.parse(element.dataset.props || "{}"); } catch (error) { console.error(error); }
    mountComponent(component, props, element, { siteContext, ...ISLAND_ATTRS });
  });
}
