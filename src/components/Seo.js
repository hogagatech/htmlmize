import { useSite, escapeHtml as esc } from "../runtime/runtime.js";

/**
 * <Seo title="..." description="..." />
 *
 * Place it anywhere in a page; the tags are moved into <head>. Canonical URL,
 * hreflang alternates, locale and site name come from the site context, so
 * you only pass page-specific values.
 *
 * Optional props: keywords, image, imageAlt, type, robots, noindex,
 * structuredData, plus sitemap fields: sitemap (false to omit), lastmod,
 * changefreq, priority.
 */
export default function Seo({
  title, description, keywords, image, imageAlt, type = "website",
  robots, noindex, structuredData,
  sitemap, lastmod, changefreq, priority
}) {
  const ctx = useSite();
  const { canonical, siteName, xDefault, localeAlternates = [] } = ctx;
  const locale = ctx.locale.replace("-", "_");

  const imageUrl = image
    ? new URL(image, ctx.siteUrl).href
    : (ctx.defaultImage ? new URL(ctx.defaultImage, ctx.siteUrl).href : "");
  const robotsValue = robots || (noindex ? "noindex,nofollow" : ctx.defaultRobots)
    || "index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1";

  const given = Object.fromEntries(Object.entries({ noindex, sitemap, lastmod, changefreq, priority }).filter(([, value]) => value !== undefined));
  ctx.page = { ...ctx.page, robots: robotsValue, ...given };

  const tags = [
    `<title>${esc(title)}</title>`,
    description ? `<meta name="description" content="${esc(description)}">` : "",
    keywords ? `<meta name="keywords" content="${esc(Array.isArray(keywords) ? keywords.join(", ") : keywords)}">` : "",
    `<meta name="robots" content="${esc(robotsValue)}">`,
    `<link rel="canonical" href="${esc(canonical)}">`,
    ...localeAlternates.map(item => `<link rel="alternate" hreflang="${esc(item.locale)}" href="${esc(item.url)}">`),
    xDefault ? `<link rel="alternate" hreflang="x-default" href="${esc(xDefault)}">` : "",
    `<meta property="og:type" content="${esc(type)}">`,
    `<meta property="og:locale" content="${esc(locale)}">`,
    ...localeAlternates
      .filter(item => item.locale.replace("-", "_") !== locale)
      .map(item => `<meta property="og:locale:alternate" content="${esc(item.locale.replace("-", "_"))}">`),
    `<meta property="og:site_name" content="${esc(siteName)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    description ? `<meta property="og:description" content="${esc(description)}">` : "",
    `<meta property="og:url" content="${esc(canonical)}">`,
    imageUrl ? `<meta property="og:image" content="${esc(imageUrl)}">` : "",
    imageUrl && imageAlt ? `<meta property="og:image:alt" content="${esc(imageAlt)}">` : "",
    `<meta name="twitter:card" content="${imageUrl ? "summary_large_image" : "summary"}">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    description ? `<meta name="twitter:description" content="${esc(description)}">` : "",
    imageUrl ? `<meta name="twitter:image" content="${esc(imageUrl)}">` : "",
    structuredData
      ? `<script type="application/ld+json">${JSON.stringify(structuredData).replace(/</g, "\\u003c")}</script>`
      : ""
  ].filter(Boolean);

  ctx.seoHtml = tags.join("\n");
  return null; // renders nothing in the body
}
