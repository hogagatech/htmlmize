import fs from "node:fs";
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
  const flagged = new Map(); // module id -> [{ file, snippet, line }]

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
      const problems = [];
      walk(ast, node => {
        if (!isTranslatorCall(node)) return;
        const [first, second, ...extra] = node.arguments;
        const key = literalKey(first);
        if (key === null || extra.length || node.arguments.some(arg => arg.type === "SpreadElement")) {
          problems.push(describeCall(site.root, file, code, node));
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

      if (problems.length) flagged.set(normalized, problems);
      if (!edits.length) return null;

      edits.sort((a, b) => b.start - a.start);
      let output = code;
      for (const edit of edits) output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
      return { code: output, map: null };
    },

    // Work out which pages contain a flagged module by following the real import graph
    // from each page's HTML entry (chunk membership is too coarse: shared chunks mix pages).
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter(item => item.type === "chunk");
      const byFile = new Map(chunks.map(chunk => [chunk.fileName, chunk]));

      for (const entry of chunks.filter(chunk => chunk.isEntry)) {
        const facade = entry.facadeModuleId || "";
        const relative = path.relative(site.dirs.generated, facade).split(path.sep).join("/");
        if (!facade.endsWith(".html") || relative.startsWith("..")) continue;

        const reachable = new Set();
        const info = this.getModuleInfo?.(facade);
        if (info) {
          const stack = [facade];
          while (stack.length) {
            const id = stack.pop();
            if (reachable.has(id)) continue;
            reachable.add(id);
            const moduleInfo = this.getModuleInfo(id);
            stack.push(...(moduleInfo?.importedIds ?? []), ...(moduleInfo?.dynamicallyImportedIds ?? []));
          }
        } else {
          // Fallback: every module of the entry chunk and the chunks it imports.
          const seen = new Set();
          const stack = [entry];
          while (stack.length) {
            const chunk = stack.pop();
            if (seen.has(chunk.fileName)) continue;
            seen.add(chunk.fileName);
            Object.keys(chunk.modules ?? {}).forEach(id => reachable.add(id));
            for (const imported of chunk.imports ?? []) if (byFile.has(imported)) stack.push(byFile.get(imported));
          }
        }

        const found = [];
        for (const id of reachable) found.push(...(flagged.get(normalizeId(id)) ?? []));
        if (found.length) report.fallbackFiles.set(relative, found);
      }
    }
  };
}

/** Where a call that can't be compiled is, for the build message. */
function describeCall(root, file, code, node) {
  const snippet = code.slice(node.start, node.end).replace(/\s+/g, " ").slice(0, 80);
  let line = null;
  try {
    // Lines in the JSX-compiled code can drift, so look the call up in the original file.
    const original = fs.readFileSync(file, "utf8");
    const index = original.indexOf(code.slice(node.start, node.end));
    if (index !== -1) line = original.slice(0, index).split("\n").length;
  } catch { /* snippet alone is fine */ }
  return { file: path.relative(root, file).split(path.sep).join("/"), line, snippet };
}
