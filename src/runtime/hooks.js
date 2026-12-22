// Hook dispatcher shared by interactive pages and islands. The active adapter
// lives on globalThis so the build-time (esbuild) copy and the browser (Vite)
// copy of this file always agree on which engine is rendering.
//
// Browser-safe: no Node imports.

const HOOK_ADAPTER = Symbol.for("htmlmize.hook-adapter");

function adapter() {
  const value = globalThis[HOOK_ADAPTER];
  if (!value) {
    throw new Error(
      "Hooks (useState, useEffect, ...) can only be used in an interactive page " +
      '(export const rendering = "interactive") or inside an <Island> component.'
    );
  }
  return value;
}

/** Run render() with `value` as the active hook adapter. Works for sync and async render. */
export function withHookAdapter(value, render) {
  const previous = globalThis[HOOK_ADAPTER];
  globalThis[HOOK_ADAPTER] = value;
  const restore = () => { globalThis[HOOK_ADAPTER] = previous; };
  let result;
  try {
    result = render();
  } catch (error) {
    restore();
    throw error;
  }
  if (result && typeof result.then === "function") return result.finally(restore);
  restore();
  return result;
}

export function useState(initialValue) { return adapter().useState(initialValue); }
export function useEffect(effect, deps) { return adapter().useEffect(effect, deps); }
export function useRef(initialValue) { return adapter().useRef(initialValue); }
export function useMemo(factory, deps) { return adapter().useMemo(factory, deps); }
export function useCallback(callback, deps) { return adapter().useCallback(callback, deps); }

// Build-time adapter: supplies deterministic initial values for the static HTML.
// Effects intentionally do not run during generation.
export function createServerHookAdapter() {
  const hooks = [];
  let index = 0;

  return {
    useState(initialValue) {
      const slot = index++;
      if (!hooks[slot]) {
        hooks[slot] = { value: typeof initialValue === "function" ? initialValue() : initialValue };
      }
      return [hooks[slot].value, () => {}];
    },
    useEffect() { index++; },
    useRef(initialValue) {
      const slot = index++;
      if (!hooks[slot]) hooks[slot] = { ref: { current: initialValue } };
      return hooks[slot].ref;
    },
    useMemo(factory) {
      const slot = index++;
      if (!hooks[slot]) hooks[slot] = { value: factory() };
      return hooks[slot].value;
    },
    useCallback(callback) {
      index++;
      return callback;
    }
  };
}
