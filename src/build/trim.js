import fs from "node:fs";
import path from "node:path";

/**
 * trimCss: remove CSS rules whose class or id selectors appear nowhere in the built
 * HTML or JavaScript. Deliberately conservative: when it can't tell, it keeps the rule.
 */

// ---------------------------------------------------------------- scanning helpers

/** Index just past the closing quote of the string that starts at `i`. */
function skipString(text, i) {
  const quote = text[i];
  for (i++; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === quote) return i + 1;
  }
  return text.length;
}

function skipComment(text, i) {
  const end = text.indexOf("*/", i + 2);
  return end === -1 ? text.length : end + 2;
}

/** Index of the "}" matching the "{" at `open`. */
function matchBrace(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' || ch === "'") i = skipString(text, i) - 1;
    else if (ch === "/" && text[i + 1] === "*") i = skipComment(text, i) - 1;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return i;
  }
  return text.length - 1;
}

/** Split on top-level commas (not inside (), [] or strings). */
function splitTopLevel(text) {
  const parts = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' || ch === "'") i = skipString(text, i) - 1;
    else if (ch === "\\") i++;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "," && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts;
}

/** Remove :not(...), :is(...), :where(...), :has(...) — their contents don't have to match for the rule to apply. */
function stripFunctional(selector) {
  let out = "";
  for (let i = 0; i < selector.length; i++) {
    const rest = selector.slice(i);
    const match = /^:(?:not|is|where|has|matches|-webkit-any|-moz-any|host-context|host)\(/.exec(rest);
    if (!match) { out += selector[i]; continue; }
    let depth = 0, j = i + match[0].length - 1;
    for (; j < selector.length; j++) {
      if (selector[j] === "(") depth++;
      else if (selector[j] === ")" && --depth === 0) break;
    }
    i = j;
  }
  return out;
}

function unescapeCss(text) {
  return text
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/\\(.)/g, "$1");
}

/** Class and id names a selector requires. */
function requiredNames(selector) {
  let text = stripFunctional(selector).replace(/\[[^\]]*\]/g, "").replace(/"[^"]*"|'[^']*'/g, "");
  const classes = [], ids = [];
  const pattern = /([.#])((?:\\.|[\w\u00a0-\uffff-])+)/g;
  let match;
  while ((match = pattern.exec(text))) {
    (match[1] === "." ? classes : ids).push(unescapeCss(match[2]));
  }
  return { classes, ids };
}

// ---------------------------------------------------------------- usage corpus

/**
 * Everything the site could use at runtime: the text of every built .html and .js file.
 * `dynamicPrefixes` are string pieces like "btn-" in ("btn-" + kind), so btn-primary is kept.
 */
export function createUsage(corpus, safelist = []) {
  const prefixes = new Set();
  for (const match of corpus.matchAll(/([\w:/-]*[-_:])(?=["'`]|\$\{)/g)) prefixes.add(match[1]);
  const exact = new Set(), patterns = [], starts = [];
  for (const item of safelist) {
    if (item instanceof RegExp) patterns.push(item);
    else if (String(item).endsWith("*")) starts.push(String(item).slice(0, -1));
    else exact.add(String(item));
  }
  const used = name => {
    if (exact.has(name) || starts.some(p => name.startsWith(p)) || patterns.some(r => r.test(name))) return true;
    if (corpus.includes(name)) return true;
    for (let i = 1; i < name.length; i++) {
      if (/[-_:]/.test(name[i - 1]) && prefixes.has(name.slice(0, i))) return true;
    }
    return false;
  };
  return { used, corpus };
}

// ---------------------------------------------------------------- pruning

const RECURSIVE_AT_RULES = new Set(["media", "supports", "layer", "container", "scope", "document", "starting-style"]);

/**
 * Walk a run of CSS rules, calling `visit({ prelude, body, at })` for each block and
 * rebuilding the text from what it returns (a replacement string, or "" to drop).
 */
function mapRules(css, visit) {
  let out = "";
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (/\s/.test(ch)) { out += ch; i++; continue; }
    if (ch === "/" && css[i + 1] === "*") { const end = skipComment(css, i); out += css.slice(i, end); i = end; continue; }

    // prelude: up to the "{" that opens a block or the ";" that ends a statement
    let j = i, depth = 0;
    for (; j < css.length; j++) {
      const c = css[j];
      if (c === '"' || c === "'") j = skipString(css, j) - 1;
      else if (c === "\\") j++;
      else if (c === "(" || c === "[") depth++;
      else if (c === ")" || c === "]") depth--;
      else if ((c === "{" || c === ";") && depth <= 0) break;
    }
    if (j >= css.length || css[j] === ";") { out += css.slice(i, j + 1); i = j + 1; continue; }

    const close = matchBrace(css, j);
    const prelude = css.slice(i, j);
    const body = css.slice(j + 1, close);
    const at = prelude.trim().startsWith("@") ? /^@([\w-]+)/.exec(prelude.trim())?.[1].toLowerCase() ?? "" : null;
    out += visit({ prelude, body, at });
    i = close + 1;
  }
  return out;
}

function pruneRules(css, usage, stats) {
  return mapRules(css, ({ prelude, body, at }) => {
    const whole = `${prelude}{${body}}`;
    if (at !== null) {
      if (!RECURSIVE_AT_RULES.has(at)) return whole; // @font-face, @keyframes, @property, ...
      const inner = pruneRules(body, usage, stats);
      return inner.trim() ? `${prelude}{${inner}}` : "";
    }
    if (body.includes("{")) return whole; // native CSS nesting: keep untouched

    const selectors = splitTopLevel(prelude);
    const kept = selectors.filter(selector => {
      const { classes, ids } = requiredNames(selector);
      return classes.every(usage.used) && ids.every(usage.used);
    });
    if (kept.length === selectors.length) return whole;
    stats.rules += selectors.length - kept.length;
    return kept.length ? `${kept.join(",")}{${body}}` : "";
  });
}

/** Drop @keyframes that no remaining rule (or script) refers to. */
function pruneKeyframes(css, usage, stats) {
  let rest = "";
  mapRules(css, function collect({ prelude, body, at }) {
    if (at && /^(?:-\w+-)?keyframes$/.test(at)) return "";
    if (at !== null && RECURSIVE_AT_RULES.has(at)) { rest += mapRules(body, collect); return ""; }
    rest += `${prelude}{${body}}`;
    return "";
  });
  return mapRules(css, function drop({ prelude, body, at }) {
    if (at && /^(?:-\w+-)?keyframes$/.test(at)) {
      const name = prelude.replace(/^\s*@[\w-]+\s*/, "").trim().replace(/^["']|["']$/g, "");
      if (!rest.includes(name) && !usage.used(name)) { stats.keyframes++; return ""; }
    } else if (at !== null && RECURSIVE_AT_RULES.has(at)) {
      return `${prelude}{${mapRules(body, drop)}}`;
    }
    return `${prelude}{${body}}`;
  });
}

export function trimCss(css, usage) {
  const stats = { rules: 0, keyframes: 0 };
  const pruned = pruneRules(css, usage, stats);
  return { css: pruneKeyframes(pruned, usage, stats), stats };
}

// ---------------------------------------------------------------- build step

function listFiles(dir, extensions) {
  const found = [];
  (function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (extensions.some(ext => entry.name.endsWith(ext))) found.push(file);
    }
  })(dir);
  return found;
}

/** Trim every .css file in the build output. Returns one line per changed file. */
export function trimOutputCss(outDir, { safelist = [] } = {}) {
  const corpus = listFiles(outDir, [".html", ".js"]).map(file => fs.readFileSync(file, "utf8")).join("\n");
  const usage = createUsage(corpus, safelist);
  const report = [];
  for (const file of listFiles(outDir, [".css"])) {
    const before = fs.readFileSync(file, "utf8");
    const { css, stats } = trimCss(before, usage);
    if (css === before) continue;
    fs.writeFileSync(file, css);
    const saved = Buffer.byteLength(before) - Buffer.byteLength(css);
    report.push(`${path.relative(outDir, file).split(path.sep).join("/")}: removed ${stats.rules} unused selector(s)` +
      `${stats.keyframes ? ` and ${stats.keyframes} keyframes` : ""}, ${saved} bytes smaller`);
  }
  return report;
}
