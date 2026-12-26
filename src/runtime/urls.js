/**
 * The public URL of a page. Shared by the build and the browser (href() in interactive pages).
 *
 *   default:        /about.html   /blog/post.html   /
 *   cleanUrls:      /about        /blog/post        /     (blog/index -> /blog/)
 */
export function pageUrl({ defaultLocale, cleanUrls = false }, locale, slug) {
  const clean = String(slug ?? "").replace(/^\/+/, "");
  const prefix = locale === defaultLocale ? "" : `/${locale}`;
  if (!clean) return `${prefix}/`;
  if (!cleanUrls) return `${prefix}/${clean}.html`;
  if (clean === "index") return `${prefix}/`;
  return clean.endsWith("/index") ? `${prefix}/${clean.slice(0, -"index".length)}` : `${prefix}/${clean}`;
}
