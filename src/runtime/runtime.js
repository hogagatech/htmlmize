// Tiny JSX -> HTML-string runtime. No React, no virtual DOM: every element
// is rendered straight to an HTML string while the page function runs.
//
// State (current locale, translator, <head> additions...) lives on a "site
// context" stored on globalThis, so every bundled copy of this file shares it.
//
// This file must stay browser-safe (no Node imports): interactive pages and
// islands run it in the browser too.

const RAW = Symbol.for("htmlmize.raw");
const CONTEXT = Symbol.for("htmlmize.context");

export const Fragment = Symbol.for("htmlmize.fragment");

const VOID_TAGS = new Set(
  "area base br col embed hr img input link meta param source track wbr".split(" ")
);
// Content of these tags is code, not text, so it must not be HTML-escaped.
const RAW_TEXT_TAGS = new Set(["script", "style"]);

const ATTRIBUTE_ALIASES = {
  className: "class",
  htmlFor: "for",
  httpEquiv: "http-equiv",
  acceptCharset: "accept-charset",
  tabIndex: "tabindex",
  crossOrigin: "crossorigin",
  srcSet: "srcset",
  autoComplete: "autocomplete",
  autoFocus: "autofocus",
  readOnly: "readonly",
  maxLength: "maxlength",
  colSpan: "colspan",
  rowSpan: "rowspan",
  noValidate: "novalidate"
};

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ESCAPES[c]);

/** Mark a string as trusted HTML so it is not escaped. */
export const raw = html => ({ [RAW]: true, html: String(html ?? "") });
const isRaw = value => value != null && typeof value === "object" && value[RAW] === true;

/** Turn any renderable value (JSX result, string, number, array...) into an HTML string. */
export function renderNode(node, { escape = true } = {}) {
  let out = "";
  for (const child of [node].flat(Infinity)) {
    if (child == null || typeof child === "boolean") continue;
    out += isRaw(child) ? child.html : escape ? escapeHtml(child) : String(child);
  }
  return out;
}

function styleToString(style) {
  return Object.entries(style)
    .filter(([, value]) => value != null && value !== false && value !== "")
    .map(([name, value]) => `${name.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}:${value}`)
    .join(";");
}

export function attributesToString(props) {
  const ctx = globalThis[CONTEXT];
  // Static pages and interactive pages mark elements with data-h / data-r.
  // Islands use data-ih / data-ir so they never collide with a page's markers.
  const handlerAttr = ctx?.handlerAttr || "data-h";
  const refAttr = ctx?.refAttr || "data-r";

  let out = "";
  const handlerIds = [];
  for (const [key, value] of Object.entries(props)) {
    if (key === "children" || key === "key" || key === "dangerouslySetInnerHTML") continue;
    if (value == null || value === false) continue;
    if (key === "ref") {
      if (value && (typeof value === "object" || typeof value === "function")) out += ` ${refAttr}="${registerRef(value)}"`;
      continue;
    }
    if (typeof value === "function") {
      handlerIds.push(registerHandler(key, value));
      continue;
    }
    const name = ATTRIBUTE_ALIASES[key] ?? key;
    if (value === true) { out += ` ${name}`; continue; }
    const text = key === "style" && typeof value === "object" ? styleToString(value) : value;
    out += ` ${name}="${escapeHtml(text)}"`;
  }
  if (handlerIds.length) out += ` ${handlerAttr}="${handlerIds.join(" ")}"`;
  return out;
}

// ------------------------------------------------------- event handlers
// onClick={() => alert("Hi")} is compiled to a data-h="h0" marker on the element.
//   - static pages: the function's SOURCE is collected into one inline script per
//     page (handlersScript) that calls addEventListener. It is copied as text, so it
//     must be self-contained (no imports, no variables from the page file).
//   - interactive pages and islands: the real function is kept (closures work) and
//     bound in the browser after every render.

function registerHandler(prop, fn) {
  if (!/^on[A-Z]/.test(prop)) {
    throw new Error(`Cannot render the function prop "${prop}" into static HTML. Only event props like onClick are supported.`);
  }
  const ctx = globalThis[CONTEXT];
  if (!ctx) throw new Error(`"${prop}" can only be used while a page is being rendered.`);
  const id = `h${ctx.handlers.length}`;
  const event = prop.slice(2).toLowerCase();

  if (ctx.clientRuntime) {
    ctx.handlers.push({ id, event, handler: fn });
    return id;
  }

  const source = fn.toString();
  if (!ctx.interactiveSSR) {
    try {
      new Function(`return (${source})`);
    } catch {
      throw new Error(`${prop} must be an arrow function or function expression, e.g. ${prop}={() => ...}. Got: ${source.slice(0, 60)}`);
    }
  }
  ctx.handlers.push({ id, event, source });
  return id;
}

function registerRef(ref) {
  const ctx = globalThis[CONTEXT];
  if (!ctx) throw new Error("ref can only be used while a page is being rendered.");
  const id = `r${ctx.refs.length}`;
  ctx.refs.push({ id, ref });
  return id;
}

/** The single <script> that binds every handler collected while rendering a static page. */
export function handlersScript(ctx) {
  if (!ctx.handlers.length) return "";
  const table = ctx.handlers
    .map(({ id, event, source }) => `${id}:[${JSON.stringify(event)},${source}]`)
    .join(",");
  const code = `(function(){var h={${table}};Object.keys(h).forEach(function(id){` +
    `document.querySelectorAll('[data-h~="'+id+'"]').forEach(function(el){el.addEventListener(h[id][0],h[id][1])})})})();`;
  return `<script>${code.replace(/<\/script/gi, "<\\/script")}</script>`;
}

/** JSX factory (esbuild is configured with jsxFactory: "__siteH"). */
export function h(type, props, ...children) {
  props = props || {};
  const kids = children.length === 0 ? props.children : children.length === 1 ? children[0] : children;

  if (type === Fragment) return raw(renderNode(kids));

  if (typeof type === "function") {
    // In an interactive render each component instance gets its own hook state.
    const adapter = globalThis[Symbol.for("htmlmize.hook-adapter")];
    const call = () => type({ ...props, children: kids });
    const result = adapter?.enterComponent ? adapter.enterComponent(type, props?.key, call) : call();
    return isRaw(result) ? result : raw(renderNode(result));
  }

  // A <textarea>'s value is its text content, not an attribute.
  if (type === "textarea" && props.value != null) {
    const { value, ...rest } = props;
    return raw(`<textarea${attributesToString(rest)}>\n${escapeHtml(String(value))}</textarea>`);
  }

  const open = `<${type}${attributesToString(props)}`;
  if (VOID_TAGS.has(type)) return raw(`${open}>`);

  let inner;
  if (props.dangerouslySetInnerHTML) inner = props.dangerouslySetInnerHTML.__html ?? "";
  else if (RAW_TEXT_TAGS.has(type)) {
    inner = renderNode(kids, { escape: false }).replace(new RegExp(`</${type}`, "gi"), `<\\/${type}`);
  } else inner = renderNode(kids);
  return raw(`${open}>${inner}</${type}>`);
}

// ---------------------------------------------------------------- context

export function createContext(values = {}) {
  return { head: [], scripts: [], handlers: [], refs: [], page: {}, seoHtml: "", ...values };
}

/** Run fn (sync or async) with `ctx` as the active site context. */
export async function withContext(ctx, fn) {
  const previous = globalThis[CONTEXT];
  globalThis[CONTEXT] = ctx;
  try {
    return await fn();
  } finally {
    globalThis[CONTEXT] = previous;
  }
}

/** Synchronous counterpart, used while rendering islands and in the browser. */
export function withContextSync(ctx, fn) {
  const previous = globalThis[CONTEXT];
  globalThis[CONTEXT] = ctx;
  try {
    return fn();
  } finally {
    globalThis[CONTEXT] = previous;
  }
}

/**
 * Access the page being rendered from any component:
 *   const { t, locale, href } = useSite();
 */
export function useSite() {
  const ctx = globalThis[CONTEXT];
  if (!ctx) throw new Error("useSite() can only be called while a page is being rendered.");
  return ctx;
}
