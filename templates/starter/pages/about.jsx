import { Seo } from "htmlmize";
import Navbar from "/components/Navbar.jsx";
import Footer from "/components/Footer.jsx";

export default function About({ t, href }) {
  return (
    <>
      <Seo title={t("about.title")} description={t("about.description")} />
      <Navbar t={t} href={href} />
      <main class="page">
        <h1>{t("about.title")}</h1>
        <p>{t("about.description")}</p>
      </main>
      <Footer t={t} />
    </>
  );
}
