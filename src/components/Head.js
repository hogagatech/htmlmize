import { useSite, renderNode } from "../runtime/runtime.js";

/**
 * <Head><link rel="preload" href="/wasm/app.wasm" as="fetch" crossOrigin="" /></Head>
 * Anything inside is moved into the page's <head>.
 */
export default function Head({ children }) {
  useSite().head.push(renderNode(children));
  return null;
}
