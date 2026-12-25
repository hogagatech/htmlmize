import { defineConfig } from "htmlmize";

export default defineConfig({
  siteName: "My Website",
  siteUrl: "https://example.com",
  defaultLocale: "en",
  locales: ["en", "fr", "es"],
  stylesheets: ["/css/styles.css"],

  //  to use tailwind
  // styleEngine: "tailwind",
  // stylesheets: ["/css/tailwind.css"],

  // How interactive pages get their translations in the browser:
  //   "inline" (default) | "external" (/fr/t-<page>.js) | "compile" (text baked into the JS) | "none"
  // translations: "inline",

  // Import aliases. "@" points at the project root by default:
  //   import Navbar from "@/components/Navbar.jsx";
  alias: { "@": "." },

  build: { minifyHtml: true, inlineCss: false, inlineJs: false }
});
