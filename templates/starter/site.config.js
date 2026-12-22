import { defineConfig } from "htmlmize";

export default defineConfig({
  siteName: "My Website",
  siteUrl: "https://example.com",
  defaultLocale: "en",
  locales: ["en", "fr", "es"],
  stylesheets: ["/css/styles.css"],

  // Import aliases. "@" points at the project root by default:
  //   import Navbar from "@/components/Navbar.jsx";
  alias: { "@": "." },

  build: { minifyHtml: true, inlineCss: false, inlineJs: false }
});
