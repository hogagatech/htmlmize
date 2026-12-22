import fs from "node:fs";
import path from "node:path";

const xml = value => String(value).replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
})[c]);

export function createSitemap(entries) {
  const urls = entries.map(entry => {
    const alternates = (entry.alternates || []).map(item =>
      `<xhtml:link rel="alternate" hreflang="${xml(item.locale)}" href="${xml(item.url)}"/>`
    ).join("");
    const xDefault = entry.xDefault
      ? `<xhtml:link rel="alternate" hreflang="x-default" href="${xml(entry.xDefault)}"/>`
      : "";
    const lastmod = entry.lastmod ? `<lastmod>${xml(entry.lastmod)}</lastmod>` : "";
    const changefreq = entry.changefreq ? `<changefreq>${xml(entry.changefreq)}</changefreq>` : "";
    const priority = Number.isFinite(entry.priority) ? `<priority>${entry.priority.toFixed(1)}</priority>` : "";
    return `<url><loc>${xml(entry.url)}</loc>${lastmod}${changefreq}${priority}${alternates}${xDefault}</url>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls}</urlset>\n`;
}

export function writeSitemap(site, outputDir, manifestPath) {
  const { sitemap } = site.config;
  if (!sitemap.enabled) return null;
  const entries = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const sitemapPath = sitemap.path || "sitemap.xml";
  if (path.isAbsolute(sitemapPath) || sitemapPath.split(/[\\/]/).includes("..")) {
    throw new Error("sitemap.path must be a safe path relative to the site root.");
  }
  const destination = path.resolve(outputDir, sitemapPath);
  if (!destination.startsWith(path.resolve(outputDir) + path.sep)) {
    throw new Error("sitemap.path must stay inside the output directory.");
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, createSitemap(entries));
  return destination;
}
