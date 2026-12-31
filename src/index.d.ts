// Types for pages, components and islands written in TypeScript (.ts/.tsx).
// htmlmize does not type-check: it strips types with esbuild. Run `tsc --noEmit` yourself.

export type Child = string | number | boolean | null | undefined | RawHtml | Child[];
export interface RawHtml { readonly __raw: string }
export type Element = RawHtml | string;

export type Translate = (key: string, vars?: Record<string, string | number>) => string;
export type Href = (slug?: string) => string;

/** Props every page component (and `<Island>` component) receives from the engine. */
export interface PageProps {
  t: Translate;
  href: Href;
  locale: string;
}

export interface SiteContext extends PageProps {
  dir?: "ltr" | "rtl";
  slug?: string;
  [key: string]: unknown;
}

export function h(type: unknown, props?: Record<string, unknown> | null, ...children: Child[]): Element;
export const Fragment: unique symbol | ((props: { children?: Child }) => Element);
export function raw(html: string): RawHtml;
export function escapeHtml(value: unknown): string;
export function renderNode(node: unknown): Promise<string> | string;
export function useSite(): SiteContext;

type SetState<S> = (value: S | ((previous: S) => S)) => void;
export function useState<S>(initial: S | (() => S)): [S, SetState<S>];
export function useState<S = undefined>(): [S | undefined, SetState<S | undefined>];
export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
export interface RefObject<T> { current: T }
export function useRef<T>(initial: T): RefObject<T>;
export function useRef<T = undefined>(): RefObject<T | undefined>;
export function useMemo<T>(factory: () => T, deps?: readonly unknown[]): T;
export function useCallback<F extends (...args: any[]) => any>(callback: F, deps?: readonly unknown[]): F;

export interface SeoProps {
  title?: string; description?: string; keywords?: string | string[];
  image?: string; imageAlt?: string; type?: string; robots?: string; noindex?: boolean;
  structuredData?: unknown;
  sitemap?: boolean; lastmod?: string | Date; changefreq?: string; priority?: number;
  [key: string]: unknown;
}
export function Seo(props: SeoProps): Element | null;
export function Head(props: { children?: Child }): Element | null;
export function Script(props: Record<string, unknown> & { children?: Child }): Element | null;
export function Island<P extends Record<string, unknown> = Record<string, unknown>>(
  props: { component: string | ((props: P & PageProps) => Element | null); props?: P }
): Element | null;

export interface SiteConfig {
  siteName?: string; siteUrl?: string; defaultLocale?: string; locales?: string[];
  stylesheets?: string[]; styleEngine?: "tailwind" | string;
  translations?: "inline" | "external" | "compile" | "none";
  trimCss?: boolean; trimJs?: boolean; trimSafelist?: (string | RegExp)[];
  cleanUrls?: boolean; alias?: Record<string, string>;
  build?: { minifyHtml?: boolean; inlineCss?: boolean; inlineJs?: boolean; [key: string]: unknown };
  [key: string]: unknown;
}
export function defineConfig(config: SiteConfig): SiteConfig;

// JSX: any HTML tag and attribute is accepted (class, for, onInput, maxlength ...).
declare global {
  namespace JSX {
    type Element = import("htmlmize").Element | Promise<import("htmlmize").Element>;
    interface IntrinsicElements { [tag: string]: Record<string, any> }
    interface ElementChildrenAttribute { children: {} }
    interface IntrinsicAttributes { key?: string | number }
  }
}
