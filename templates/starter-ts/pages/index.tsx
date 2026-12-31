import { Seo, type PageProps } from "htmlmize";
// Relative and "@/" imports type-check; always write the file extension:
import Navbar from "../components/Navbar.tsx"; // relative
import Hero from "@/components/Hero.tsx"; // alias (also understood by tsc through tsconfig "paths")
import Footer from "@/components/Footer.tsx";

export default function Home({ t, href }: PageProps) {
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
