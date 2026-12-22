// Public, browser-safe API. Pages and components import from here:
//
//   import { Seo, Head, Script, Island, useSite, useState } from "htmlmize";
//
// Build tooling lives in "htmlmize/build/*" and "htmlmize/vite".

export { h, Fragment, raw, escapeHtml, renderNode, useSite } from "./runtime/runtime.js";
export { useState, useEffect, useRef, useMemo, useCallback } from "./runtime/hooks.js";
export { default as Seo } from "./components/Seo.js";
export { default as Head } from "./components/Head.js";
export { default as Script } from "./components/Script.js";
export { default as Island } from "./components/Island.js";
export { fileSizeToMb, formatDate, truncate } from "./components/helpers.js";

/** Identity helper that gives site.config.js editor autocomplete. */
export function defineConfig(config) {
  return config;
}
