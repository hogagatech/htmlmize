import type { Translate } from "htmlmize";

export default function Footer({ t }: { t: Translate }) {
  return <footer class="footer">{t("footer.rights", { year: new Date().getFullYear() })}</footer>;
}
