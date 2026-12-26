// import { Seo } from "htmlmize";
import Navbar from "/components/main/Navbar"
import Footer from "/components/main/Footer"
import { useState, useEffect, useRef, useMemo } from "htmlmize"

// The generator renders this page to HTML, then Vite bundles it for the browser.
export const rendering = "interactive"

// Returns an array of getTranslations namespaces the page needs. Return [] if the page doesn't use translations.
export const getTranslations = [];

export default function Tools({ href }) {
  const [open, setOpen] = useState(false)
  const [count, setCount] = useState(0)
  const double = useMemo(() => count * 2, [count])
  const button = useRef(null)

  useEffect(() => {
    document.title = `Tools: ${count}`
  }, [count])

  useEffect(() => {
    if (open) button.current?.focus()
  }, [open])

  return (
    <>
      {/* <Seo title="Tools" description="A collection of handy tools." /> */}
      <Navbar href={href} />
        <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
          <h1 className="text-3xl font-bold tracking-tight text-gray-900">Tools</h1>
          <p className="mt-2 text-base text-gray-600">
            A collection of handy tools.
          </p>

          <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <button
              ref={button}
              type="button"
              aria-expanded={open ? "true" : "false"}
              onClick={() => setOpen(value => !value)}
              className="inline-flex items-center rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-900 focus:ring-offset-2"
            >
              {open ? "Hide details" : "Show details"}
            </button>
            {open ? (
              <p className="mt-3 text-sm text-gray-600">
                A collection of handy tools.
              </p>
            ) : null}
          </section>

          <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setCount(value => value + 1)}
                className="inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
              >
                Count: {count}
              </button>
              <button
                type="button"
                onClick={() => setCount(value => value - 1)}
                className="inline-flex items-center rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-gray-900 focus:ring-offset-2"
              >
                Decrease
              </button>
            </div>
            <p className="mt-3 text-sm font-medium text-gray-900">
              Double: {double}
            </p>
          </section>
        </main>
      <Footer />
    </>
  )
}