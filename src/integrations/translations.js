import fs from "node:fs";
import path from "node:path";

const SAFE_NAMESPACE = /^[\w.-]+$/;

/**
 * Load and merge locales/<locale>/<namespace>.json for the namespaces a page asks for.
 * Later namespaces override earlier ones.
 */
export function loadTranslations(root, locale, namespaces, { strict = false } = {}) {
  const dictionary = {};
  for (const namespace of namespaces) {
    if (!SAFE_NAMESPACE.test(namespace)) {
      throw new Error(`Invalid translation namespace "${namespace}" (use letters, digits, ".", "_" or "-").`);
    }
    const file = path.join(root, "locales", locale, `${namespace}.json`);
    if (!fs.existsSync(file)) {
      if (strict) throw new Error(`Missing translation file: ${path.relative(root, file)}`);
      continue;
    }
    try {
      Object.assign(dictionary, JSON.parse(fs.readFileSync(file, "utf8")));
    } catch (error) {
      throw new Error(`Invalid JSON in ${path.relative(root, file)}: ${error.message}`);
    }
  }
  return dictionary;
}

/**
 * Create t(key, vars). Values are NOT HTML-escaped here: JSX escapes text and
 * attributes when it renders them, so escaping again would double-encode "&".
 */
export function createTranslator(locale, dictionary, strict = false) {
  return (key, variables = {}) => {
    let value = dictionary[key];
    if (value === undefined) {
      if (strict) throw new Error(`Missing "${key}" translation for ${locale}`);
      value = key;
    }
    value = String(value);
    for (const [name, replacement] of Object.entries(variables)) {
      value = value.replaceAll(`{{${name}}}`, String(replacement));
    }
    return value;
  };
}

/** Inline <script> that exposes a page's dictionary to browser code as window.APP_LOCALES[locale]. */
export function dictionaryScript(locale, dictionary) {
  const json = JSON.stringify(dictionary)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return `<script>window.APP_LOCALES=window.APP_LOCALES||{};window.APP_LOCALES[${JSON.stringify(locale)}]=${json};</script>`;
}
