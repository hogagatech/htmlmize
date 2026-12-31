import { pageUrl } from "./urls.js";
// Browser-side hook engine. It re-renders a component into a container with
// innerHTML whenever state changes (no DOM diffing), then re-attaches event
// handlers and refs and restores keyboard focus.
//
// Used for interactive pages (the whole page) and for islands (one component).
// Browser-safe: no Node imports.

import { renderNode, withContextSync } from "./runtime.js";
import { withHookAdapter } from "./hooks.js";

/** ref={object} sets .current; ref={function} is called with the element (or null). */
function assignRef(ref, element) {
  try {
    if (typeof ref === "function") ref(element);
    else if (ref && typeof ref === "object") ref.current = element;
  } catch (error) {
    console.error(error);
  }
}

function depsEqual(previous, next) {
  if (!previous || !next || previous.length !== next.length) return false;
  return next.every((value, index) => Object.is(value, previous[index]));
}

function createHookEngine(container, component, props, siteContext, options) {
  const handlerAttr = options.handlerAttr || "data-h";
  const refAttr = options.refAttr || "data-r";
  // Hook state belongs to a component instance, not to the page: a child that appears,
  // disappears or re-renders never shifts another component's hooks. An instance is the
  // component function plus its `key` prop, or its position among calls to that function.
  const rootScope = { hooks: [], index: 0 };
  const scopes = new Map();     // component function -> Map(instance id -> scope)
  let current = rootScope;
  let callCounts = new Map();   // per render: how many times each component was called
  let finishCounter = 0;        // per render: order in which components finished (children first)
  let visited = new Set();      // per render: scopes that rendered
  let queued = false;
  let destroyed = false;
  let rendering = false;
  let previousRefs = [];

  const engine = {
    useState(initialValue) {
      const index = current.index++;
      const hooks = current.hooks;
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
      const index = current.index++;
      const hooks = current.hooks;
      const nextDeps = deps === undefined ? null : [...deps];
      if (!hooks[index]) {
        hooks[index] = { type: "effect", effect, cleanup: undefined, previousDeps: undefined, nextDeps };
      } else {
        hooks[index].effect = effect;
        hooks[index].nextDeps = nextDeps;
      }
    },

    useRef(initialValue) {
      const index = current.index++;
      const hooks = current.hooks;
      if (!hooks[index]) hooks[index] = { type: "ref", ref: { current: initialValue } };
      return hooks[index].ref;
    },

    useMemo(factory, deps) {
      const index = current.index++;
      const hooks = current.hooks;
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
    },

    /** Called by h() around every function component, so it runs with its own hook state. */
    enterComponent(type, key, call) {
      const position = callCounts.get(type) ?? 0;
      callCounts.set(type, position + 1);
      const id = key === undefined || key === null ? `#${position}` : `key:${key}`;
      let instances = scopes.get(type);
      if (!instances) scopes.set(type, instances = new Map());
      let scope = instances.get(id);
      if (!scope) instances.set(id, scope = { hooks: [], index: 0 });
      visited.add(scope);
      scope.index = 0;
      const previous = current;
      current = scope;
      try { return call(); } finally { current = previous; scope.order = ++finishCounter; }
    }
  };

  function allScopes() {
    const list = [];
    for (const instances of scopes.values()) list.push(...instances.values());
    list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)); // finished first = deepest first
    list.push(rootScope); // children's effects run before the page's own
    return list;
  }

  function disposeScope(scope) {
    for (const hook of scope.hooks) {
      if (hook?.type === "effect" && typeof hook.cleanup === "function") {
        try { hook.cleanup(); } catch (error) { console.error(error); }
      }
      if (hook?.type === "ref" && hook.ref) hook.ref.current = null;
    }
  }

  /** After a render: components that no longer render are unmounted (effects cleaned up, state dropped). */
  function dropUnmounted() {
    for (const [type, instances] of scopes) {
      for (const [id, scope] of instances) {
        if (visited.has(scope)) continue;
        disposeScope(scope);
        instances.delete(id);
      }
      if (!instances.size) scopes.delete(type);
    }
  }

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
    for (const { ref } of previousRefs) assignRef(ref, null);
    previousRefs = ctx.refs;
    for (const { id, ref } of ctx.refs) {
      assignRef(ref, container.querySelector(`[${refAttr}="${CSS.escape(id)}"]`) || null);
    }
  }

  // Like React: every effect whose dependencies changed first runs its cleanup, then
  // the new effects run (children before parents, in hook order).
  function runEffects() {
    const pending = [];
    for (const scope of allScopes()) {
      for (const hook of scope.hooks) {
        if (!hook || hook.type !== "effect" || depsEqual(hook.previousDeps, hook.nextDeps)) continue;
        pending.push(hook);
      }
    }
    for (const hook of pending) {
      const cleanup = hook.cleanup;
      hook.cleanup = undefined;
      if (typeof cleanup === "function") {
        try { cleanup(); } catch (error) { console.error(error); }
      }
    }
    for (const hook of pending) {
      try {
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

    rootScope.index = 0;
    current = rootScope;
    callCounts = new Map();
    finishCounter = 0;
    visited = new Set();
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

    dropUnmounted();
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
    for (const scope of allScopes()) disposeScope(scope);
    for (const { ref } of previousRefs) assignRef(ref, null);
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
  const href = slug => pageUrl(pageConfig, locale, slug);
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
