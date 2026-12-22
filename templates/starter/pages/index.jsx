import { Seo } from "htmlmize";
// All three import styles work, always with the file extension:
import Navbar from "../components/Navbar.jsx"; // relative
import Hero from "/components/Hero.jsx"; // root-relative
import Footer from "@/components/Footer.jsx"; // alias

export default function Home({ t, href }) {
  return (
    <>
      <Seo
        title={t("home.title")}
        description={t("home.description")}
        priority={1}
      />
      <Navbar t={t} href={href} />
      <main>
        <Hero title={t("home.title")} subtitle={t("home.description")} />
      </main>
      <Footer t={t} />
    </>
  );
}
