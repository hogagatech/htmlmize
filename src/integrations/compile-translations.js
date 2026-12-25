import path from "node:path";
import { parseSync } from "vite";

const normalizeId = id => path.resolve(id.split("?")[0]).split(path.sep).join("/");
const FORMAT_PLACEHOLDER = String.raw`/\{\{(\w+)\}\}/g`;

function walk(node, visit) {
  if (!node || typeof node.type !== "string") return;
  visit(node);
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (Array.isArray(value)) value.forEach(item => item && typeof item.type === "string" && walk(item, visit));
    else if (value && typeof value.type === "string") walk(value, visit);
  }
}

/** The key of a call like t("a.b") or t(`a.b`) when it is a plain string, otherwise null. */
function literalKey(node) {
  if (!node) return null;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral" && node.expressions.length === 0 && node.quasis.length === 1) {
    return node.quasis[0].value.cooked;
  }
  return null;
}

const isTranslatorCall = node =>
  node.type === "CallExpression" && (
    (node.callee.type === "Identifier" && node.callee.name === "t") ||
    (node.callee.type === "MemberExpression" && !node.callee.computed &&
      node.callee.property.type === "Identifier" && node.callee.property.name === "t")
  );

/**
 * Replace t("key") with the text for one locale while bundling, so the browser code
 * needs no dictionary and no t(). Calls it cannot replace (dynamic keys such as
 * t("a." + id), spread arguments) mark their module; any page whose browser code
 * includes such a module is reported in `report.fallbackFiles` and gets the inline
 * dictionary instead.
 */
export function compileTranslationsPlugin(site, { locale, dictionary, report }) {
  const projectRoot = normalizeId(site.root) + "/";
  const strict = site.config.strictTranslations;
  const flagged = new Set();

  return {
    name: "htmlmize:compile-translations",
    enforce: "pre",
    transform(code, id) {
      const file = id.split("?")[0];
      if (!/\.(jsx|js|mjs)$/.test(file) || !/\bt\s*\(/.test(code)) return null;
      const normalized = normalizeId(file);
      if (!normalized.startsWith(projectRoot) || normalized.includes("/node_modules/")) return null;
      if (normalized.includes("/.htmlmize/")) return null;

      // The JSX plugin has already run, so this is plain JavaScript.
      const parsed = parseSync(file, code, { lang: "js", sourceType: "module" });
      if (parsed.errors.length) return null; // let the normal pipeline report the syntax error
      const ast = parsed.program;

      const edits = []; // { start, end, text }
      let unresolved = false;
      walk(ast, node => {
        if (!isTranslatorCall(node)) return;
        const [first, second, ...extra] = node.arguments;
        const key = literalKey(first);
        if (key === null || extra.length || node.arguments.some(arg => arg.type === "SpreadElement")) {
          unresolved = true;
          return;
        }
        if (!(key in dictionary) && strict) {
          throw new Error(`Missing "${key}" translation for ${locale} (used in ${path.relative(site.root, file)}).`);
        }
        const text = String(dictionary[key] ?? key); // same fallback as t() when a key is missing
        const literal = JSON.stringify(text);
        if (!second) {
          edits.push({ start: node.start, end: node.end, text: literal });
        } else if (text.includes("{{")) {
          edits.push({
            start: node.start, end: second.start,
            text: `((v={})=>${literal}.replace(${FORMAT_PLACEHOLDER},(m,k)=>k in v?String(v[k]):m))(`
          });
          edits.push({ start: second.end, end: node.end, text: ")" });
        } else {
          // Keep the variables argument (it may have side effects) but return the text.
          edits.push({ start: node.start, end: second.start, text: "(" });
          edits.push({ start: second.end, end: node.end, text: `,${literal})` });
        }
      });

      if (unresolved) flagged.add(normalized);
      if (!edits.length) return null;

      edits.sort((a, b) => b.start - a.start);
      let output = code;
      for (const edit of edits) output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
      return { code: output, map: null };
    },

    // Work out which entry bundles (one per page / islands file) contain a flagged module.
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter(item => item.type === "chunk");
      const byFile = new Map(chunks.map(chunk => [chunk.fileName, chunk]));
      for (const entry of chunks.filter(chunk => chunk.isEntry)) {
        // Each page's HTML is a Rollup entry; its chunk (plus shared chunks) is that page's browser code.
        const facade = entry.facadeModuleId || "";
        const relative = path.relative(site.dirs.generated, facade).split(path.sep).join("/");
        if (!facade.endsWith(".html") || relative.startsWith("..")) continue;
        const seen = new Set();
        const stack = [entry];
        while (stack.length) {
          const chunk = stack.pop();
          if (seen.has(chunk.fileName)) continue;
          seen.add(chunk.fileName);
          for (const moduleId of Object.keys(chunk.modules ?? {})) {
            if (flagged.has(normalizeId(moduleId))) report.fallbackFiles.add(relative);
          }
          for (const imported of chunk.imports ?? []) {
            const next = byFile.get(imported);
            if (next) stack.push(next);
          }
        }
      }
    }
  };
}
