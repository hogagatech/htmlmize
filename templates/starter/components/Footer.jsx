export default function Footer({ t }) {
  return <footer class="footer">{t("footer.rights", { year: new Date().getFullYear() })}</footer>;
}
