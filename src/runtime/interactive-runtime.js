// Browser-side hook engine. It re-renders a component into a container with
// innerHTML whenever state changes (no DOM diffing), then re-attaches event
// handlers and refs and restores keyboard focus.
//
// Used for interactive pages (the whole page) and for islands (one component).
// Browser-safe: no Node imports.

import { renderNode, withContextSync } from "./runtime.js";
import { withHookAdapter } from "./hooks.js";

function depsEqual(previous, next) {
  if (!previous || !next || previous.length !== next.length) return false;
  return next.every((value, index) => Object.is(value, previous[index]));
}

function createHookEngine(container, component, props, siteContext, options) {
  const handlerAttr = options.handlerAttr || "data-h";
  const refAttr = options.refAttr || "data-r";
  const hooks = [];
  let hookIndex = 0;
  let queued = false;
  let destroyed = false;
  let rendering = false;
  let previousRefs = [];

  const engine = {
    useState(initialValue) {
      const index = hookIndex++;
      let hook = hooks[index];
      if (!hook) {
        hook = hooks[index] = {
          type: "state",
          value: typeof initialValue === "function" ? initialValue() : initialValue
        };
        // Created once per hook, so the setter keeps the same identity every render.
        hook.set = updater => {
          if (destroyed) return;
          const next = typeof updater === "function" ? updater(hook.value) : updater;
          if (Object.is(hook.value, next)) return;
          if (rendering) {
            throw new Error("Do not call a state setter while rendering; use an event handler or useEffect.");
          }
          hook.value = next;
          scheduleRender();
        };
      }
      return [hook.value, hook.set];
    },

    useEffect(effect, deps) {
      const index = hookIndex++;
      const nextDeps = deps === undefined ? null : [...deps];
      if (!hooks[index]) {
        hooks[index] = { type: "effect", effect, cleanup: undefined, previousDeps: undefined, nextDeps };
      } else {
        hooks[index].effect = effect;
        hooks[index].nextDeps = nextDeps;
      }
    },

    useRef(initialValue) {
      const index = hookIndex++;
      if (!hooks[index]) hooks[index] = { type: "ref", ref: { current: initialValue } };
      return hooks[index].ref;
    },

    useMemo(factory, deps) {
      const index = hookIndex++;
      const nextDeps = deps === undefined ? null : [...deps];
      if (!hooks[index]) {
        hooks[index] = { type: "memo", value: factory(), deps: nextDeps };
      } else if (!depsEqual(hooks[index].deps, nextDeps)) {
        hooks[index].value = factory();
        hooks[index].deps = nextDeps;
      }
      return hooks[index].value;
    },

    useCallback(callback, deps) {
      return engine.useMemo(() => callback, deps);
    }
  };

  function scheduleRender() {
    if (queued || destroyed) return;
    queued = true;
    queueMicrotask(renderNow);
  }

  // innerHTML replaces every element, so remember where focus was (as a path of
  // child indexes from the root) and put it back on the equivalent new element.
  function captureFocus() {
    const active = document.activeElement;
    if (!active || active === container || !container.contains(active)) return null;
    const path = [];
    for (let node = active; node !== container; node = node.parentNode) {
      path.unshift(Array.prototype.indexOf.call(node.parentNode.children, node));
    }
    return { path, start: active.selectionStart ?? null, end: active.selectionEnd ?? null };
  }

  function restoreFocus(saved) {
    if (!saved) return;
    let node = container;
    for (const index of saved.path) node = node?.children[index];
    if (!node || typeof node.focus !== "function") return;
    node.focus({ preventScroll: true });
    if (saved.start != null) {
      try { node.setSelectionRange(saved.start, saved.end); } catch { /* not a text field */ }
    }
  }

  function bindEvents(ctx) {
    for (const { id, event, handler } of ctx.handlers) {
      container.querySelectorAll(`[${handlerAttr}~="${CSS.escape(id)}"]`).forEach(element => {
        element.addEventListener(event, handler);
      });
    }
  }

  function bindRefs(ctx) {
    for (const { ref } of previousRefs) {
      if (ref && typeof ref === "object") ref.current = null;
    }
    previousRefs = ctx.refs;
    for (const { id, ref } of ctx.refs) {
      const element = container.querySelector(`[${refAttr}="${CSS.escape(id)}"]`);
      if (ref && typeof ref === "object") ref.current = element || null;
    }
  }

  function runEffects() {
    for (const hook of hooks) {
      if (!hook || hook.type !== "effect") continue;
      if (depsEqual(hook.previousDeps, hook.nextDeps)) continue;
      try {
        if (typeof hook.cleanup === "function") hook.cleanup();
        const result = hook.effect();
        hook.cleanup = typeof result === "function" ? result : undefined;
      } catch (error) {
        console.error(error); // one failing effect must not block the others
      }
      hook.previousDeps = hook.nextDeps;
    }
  }

  function renderNow() {
    queued = false;
    if (destroyed) return;

    hookIndex = 0;
    const ctx = {
      ...siteContext,
      head: [], scripts: [], page: {}, seoHtml: "", handlers: [], refs: [],
      clientRuntime: true, handlerAttr, refAttr
    };
    let markup;
    rendering = true;
    try {
      markup = withHookAdapter(engine, () => withContextSync(ctx, () => renderNode(component(props))));
    } catch (error) {
      console.error(error); // keep the previous DOM if a render throws
      return;
    } finally {
      rendering = false;
    }

    const focus = captureFocus();
    container.innerHTML = markup;
    restoreFocus(focus); // before effects, so an effect that calls .focus() still wins
    bindRefs(ctx);
    bindEvents(ctx);
    runEffects();
  }

  renderNow();

  return function unmount() {
    destroyed = true;
    for (const hook of hooks) {
      if (hook?.type === "effect" && typeof hook.cleanup === "function") hook.cleanup();
      if (hook?.type === "ref" && hook.ref) hook.ref.current = null;
    }
    for (const { ref } of previousRefs) {
      if (ref && typeof ref === "object") ref.current = null;
    }
  };
}

/** Mount one component into `container`. Returns an unmount function. */
export function mountComponent(component, props, container, options = {}) {
  if (!container) throw new Error("Mount element was not found.");
  return createHookEngine(container, component, props, options.siteContext || {}, options);
}

/** Mount a whole page (used by the generated entry of an interactive page). */
export function mountInteractivePage(component, props, siteContext, container) {
  return mountComponent(component, props, container, { siteContext });
}

/**
 * Rebuild the site context (t, href, locale...) in the browser from the small
 * config object the generator embeds in each browser entry.
 */
export function createClientContext(pageConfig) {
  const locale = document.documentElement.lang || pageConfig.defaultLocale;
  const dictionary = globalThis.APP_LOCALES?.[locale] || {};
  let warned = false;
  const t = (key, variables = {}) => {
    if (pageConfig.translations === "compile" && !warned && !(key in dictionary)) {
      // In "compile" mode every literal t("key") was replaced at build time. A call that
      // still reaches here has a dynamic key or an aliased function name.
      warned = true;
      console.warn(`htmlmize: t("${key}") was called at runtime but this page has no dictionary ("translations: compile"). Use a literal key, or set translations to "inline" for this page.`);
    }
    let value = String(dictionary[key] ?? key);
    for (const [name, replacement] of Object.entries(variables)) {
      value = value.replaceAll(`{{${name}}}`, String(replacement));
    }
    return value;
  };
  const prefix = locale === pageConfig.defaultLocale ? "" : `/${locale}`;
  const href = slug => (slug ? `${prefix}/${slug}.html` : `${prefix}/`);
  const multiLocale = pageConfig.locales.length > 1;
  return {
    locale,
    dir: document.documentElement.dir || "ltr",
    slug: pageConfig.slug,
    t,
    href,
    siteName: pageConfig.siteName,
    siteUrl: pageConfig.siteUrl,
    defaultImage: pageConfig.defaultImage,
    defaultRobots: pageConfig.defaultRobots,
    canonical: pageConfig.localeUrls[locale],
    localeAlternates: multiLocale
      ? pageConfig.locales.map(code => ({ locale: code, url: pageConfig.localeUrls[code] }))
      : [],
    xDefault: multiLocale ? pageConfig.localeUrls[pageConfig.defaultLocale] : ""
  };
}
