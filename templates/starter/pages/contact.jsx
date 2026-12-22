import { Seo, useState } from "htmlmize";
import Navbar from "@/components/Navbar.jsx";
import Footer from "@/components/Footer.jsx";

// Interactive pages run in the browser too, so hooks work directly in the page.
export const rendering = "interactive";
export const getTranslations = ["common", "contact"];

const MAX = 200;

export default function Contact({ t, href }) {
  const [message, setMessage] = useState("");
  return (
    <>
      <Seo title={t("contact.title")} description={t("contact.description")} />
      <Navbar t={t} href={href} />
      <main class="page">
        <h1>{t("contact.title")}</h1>
        <label for="message">{t("contact.message")}</label>
        <textarea
          id="message"
          rows="5"
          maxlength={MAX}
          value={message}
          onInput={(event) => setMessage(event.target.value)}
        />
        <p class="counter">
          {message.length} / {MAX}
        </p>
      </main>
      <Footer t={t} />
    </>
  );
}
