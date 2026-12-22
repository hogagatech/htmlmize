export default function Navbar({ t, href }) {
  return (
    <header class="navbar">
      <a class="brand" href={href("")}>{t("site.name")}</a>
      <nav>
        <a href={href("")}>{t("nav.home")}</a>
        <a href={href("about")}>{t("nav.about")}</a>
        <a href={href("contact")}>{t("nav.contact")}</a>
      </nav>
    </header>
  );
}
