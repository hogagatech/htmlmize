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


const stringOf = node =>
  node && node.type === "Literal" && typeof node.value === "string" ? node.value
  : node && node.type === "TemplateLiteral" && node.expressions.length === 0 ? node.quasis[0].value.cooked
  : null;

/**
 * What a computed key expression can be, as far as the source says:
 *   "a" + x, `a${x}`   -> prefix "a"   (every key starting with "a")
 *   c ? "a" : "b"      -> exactly "a" or "b"
 * `opaque` is true when part of the expression (a variable, a property, a call) is not
 * described by a literal; those are resolved from the strings found in the source instead.
 */
function expressionCandidates(node, out = { exact: new Set(), prefixes: new Set(), opaque: false }) {
  if (!node) { out.opaque = true; return out; }
  const literal = stringOf(node);
  if (literal !== null) { out.exact.add(literal); return out; }
  if (node.type === "ConditionalExpression") {
    expressionCandidates(node.consequent, out);
    expressionCandidates(node.alternate, out);
  } else if (node.type === "LogicalExpression") {
    expressionCandidates(node.left, out);
    expressionCandidates(node.right, out);
  } else if (node.type === "ParenthesizedExpression") {
    expressionCandidates(node.expression, out);
  } else if (node.type === "BinaryExpression" && node.operator === "+") {
    let left = node.left;
    while (left.type === "BinaryExpression" && left.operator === "+") left = left.left;
    const prefix = stringOf(left) ?? (left.type === "TemplateLiteral" ? left.quasis[0].value.cooked : null);
    if (prefix) out.prefixes.add(prefix); else out.opaque = true;
  } else if (node.type === "TemplateLiteral") {
    const prefix = node.quasis[0].value.cooked;
    if (prefix) out.prefixes.add(prefix); else out.opaque = true;
  } else {
    out.opaque = true;
  }
  return out;
}

/** Every string in a module that is not the key of a t("literal") call (those are compiled directly). */
function collectLiterals(ast) {
  const skip = new Set();
  const literals = new Set();
  walk(ast, node => {
    if (isTranslatorCall(node) && node.arguments[0]) skip.add(node.arguments[0]);
    if (skip.has(node)) return;
    const value = stringOf(node);
    if (value !== null && value.length) literals.add(value);
  });
  return literals;
}

function jsonStrings(value, into) {
  if (typeof value === "string") into.add(value);
  else if (Array.isArray(value)) value.forEach(item => jsonStrings(item, into));
  else if (value && typeof value === "object") Object.values(value).forEach(item => jsonStrings(item, into));
}

const TABLE_HELPER = (table) =>
  `const __htmlmizeT=((d,w={})=>(k,v={})=>{if(!Object.hasOwn(d,k)&&!w[k]){w[k]=1;console.warn('htmlmize: t("'+k+'") is not among the keys compiled for this module. Use translations: "inline" if this key only arrives at runtime.')}let s=String(Object.hasOwn(d,k)?d[k]:k);for(const n in v)s=s.replaceAll("{{"+n+"}}",String(v[n]));return s})(${JSON.stringify(table)});\n`;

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
  const dictionaryKeys = Object.keys(dictionary);
  const scanned = new Map(); // file -> { literals, specifiers }
  const closures = new Map(); // file -> Set of strings reachable from the file

  const isProjectFile = id => {
    const normalized = normalizeId(id);
    return normalized.startsWith(projectRoot) && !normalized.includes("/node_modules/") &&
      !normalized.includes("/.htmlmize/") && /\.(tsx|ts|jsx|js|mjs|json)$/.test(normalized);
  };

  /** Strings and import specifiers of one source file (read from disk, JSX allowed). */
  function scanSource(file) {
    if (scanned.has(file)) return scanned.get(file);
    const result = { literals: new Set(), specifiers: [] };
    scanned.set(file, result);
    try {
      const source = fs.readFileSync(file, "utf8");
      if (file.endsWith(".json")) {
        jsonStrings(JSON.parse(source), result.literals);
      } else {
        const parsed = parseSync(file, source, { lang: file.endsWith(".tsx") ? "tsx" : file.endsWith(".ts") ? "ts" : "jsx", sourceType: "module" });
        if (!parsed.errors.length) {
          result.literals = collectLiterals(parsed.program);
          for (const node of parsed.program.body) {
            if (node.source && /^(Import|ExportNamed|ExportAll)Declaration$/.test(node.type)) {
              result.specifiers.push(node.source.value);
            }
          }
        }
      }
    } catch { /* unreadable file: no candidates from it */ }
    return result;
  }

  /** Files and strings reachable from `file` through project imports, however deep. */
  async function closureOf(context, file) {
    if (closures.has(file)) return closures.get(file);
    const files = new Set();
    const literals = new Set();
    const stack = [file];
    while (stack.length) {
      const current = stack.pop();
      if (files.has(current)) continue;
      files.add(current);
      const { literals: own, specifiers } = scanSource(current);
      own.forEach(value => literals.add(value));
      for (const specifier of specifiers) {
        const resolved = await context.resolve(specifier, current);
        if (resolved && !resolved.external && isProjectFile(resolved.id)) stack.push(resolved.id.split("?")[0]);
      }
    }
    const result = { files, literals };
    closures.set(file, result);
    return result;
  }

  // The keys passed to a component usually live in the page that renders it, not in the
  // component. So a module's candidates come from every page whose browser code reaches it.
  const entryClosures = []; // one per page / islands entry file
  async function candidateStrings(context, file) {
    const all = new Set();
    let reached = false;
    for (const closure of entryClosures) {
      if (!closure.files.has(file)) continue;
      reached = true;
      closure.literals.forEach(value => all.add(value));
    }
    if (!reached) (await closureOf(context, file)).literals.forEach(value => all.add(value));
    return all;
  }

  return {
    name: "htmlmize:compile-translations",
    enforce: "pre",
    async buildStart() {
      entryClosures.length = 0;
      if (!fs.existsSync(site.dirs.entries)) return;
      for (const folder of fs.readdirSync(site.dirs.entries)) {
        for (const name of ["page.js", "islands.js"]) {
          const entry = path.join(site.dirs.entries, folder, name);
          if (fs.existsSync(entry)) entryClosures.push(await closureOf(this, entry));
        }
      }
    },
    async transform(code, id) {
      const file = id.split("?")[0];
      if (!/\.(tsx|ts|jsx|js|mjs)$/.test(file) || !/\bt\s*\(/.test(code)) return null;
      const normalized = normalizeId(file);
      if (!normalized.startsWith(projectRoot) || normalized.includes("/node_modules/")) return null;
      if (normalized.includes("/.htmlmize/")) return null;

      // The JSX plugin has already run, so this is plain JavaScript.
      const parsed = parseSync(file, code, { lang: "js", sourceType: "module" });
      if (parsed.errors.length) return null; // let the normal pipeline report the syntax error
      const ast = parsed.program;

      const edits = []; // { start, end, text }
      const problems = [];
      const dynamicCalls = []; // t(<expression>) calls, resolved below (needs async work)
      walk(ast, node => {
        if (!isTranslatorCall(node)) return;
        const [first, second, ...extra] = node.arguments;
        const key = literalKey(first);
        if (key === null || extra.length || node.arguments.some(arg => arg.type === "SpreadElement")) {
          if (first && key === null && !extra.length && !node.arguments.some(arg => arg.type === "SpreadElement")) {
            dynamicCalls.push(node);
          } else {
            problems.push(describeCall(site.root, file, code, node));
          }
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

      // t(item.key), t(error), t("nav." + tab): work out which keys the code can produce and
      // bake a small lookup table into this module instead of shipping the dictionary.
      const table = {};
      // With no translations at all, t(x) returns x, so there is nothing to look up or ship.
      for (const node of dictionaryKeys.length ? dynamicCalls : []) {
        const { exact, prefixes, opaque } = expressionCandidates(node.arguments[0]);
        const candidates = new Set([...exact].filter(candidate => candidate in dictionary));
        for (const prefix of prefixes) {
          for (const dictionaryKey of dictionaryKeys) if (dictionaryKey.startsWith(prefix)) candidates.add(dictionaryKey);
        }
        if (opaque) {
          for (const value of await candidateStrings(this, file)) if (value in dictionary) candidates.add(value);
        }
        if (!candidates.size) {
          problems.push(describeCall(site.root, file, code, node));
          continue;
        }
        for (const candidate of candidates) table[candidate] = String(dictionary[candidate]);
        edits.push({ start: node.callee.start, end: node.callee.end, text: "__htmlmizeT" });
        report.computed.push({ ...describeCall(site.root, file, code, node), keys: [...candidates] });
      }

      if (problems.length) flagged.set(normalized, problems);
      if (!edits.length) return null;

      edits.sort((a, b) => b.start - a.start);
      let output = code;
      for (const edit of edits) output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
      if (Object.keys(table).length) output = TABLE_HELPER(table) + output;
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
