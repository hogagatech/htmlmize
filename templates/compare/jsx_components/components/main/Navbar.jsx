import { useState } from "htmlmize"

export default function Navbar({ href }) {
  const [open, setOpen] = useState(false)

  const links = [
    { to: "", label: "Home" },
    { to: "about", label: "About" },
    { to: "contact", label: "Contact" },
  ]

  return (
    <header className="sticky top-0 z-50 border-b border-gray-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
        <a href={href("")} className="text-lg font-bold tracking-tight text-gray-900">
          MySite
        </a>

        {/* Desktop nav */}
        <nav className="hidden items-center gap-6 sm:flex">
          {links.map(({ to, label }) => (
            <a
              key={to || "home"}
              href={href(to)}
              className="text-sm font-medium text-gray-600 transition hover:text-gray-900"
            >
              {label}
            </a>
          ))}
        </nav>

        {/* Mobile toggle */}
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          aria-expanded={open ? "true" : "false"}
          aria-label="Toggle menu"
          className="inline-flex items-center rounded-lg p-2 text-gray-600 hover:bg-gray-100 sm:hidden"
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            {open ? (
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            )}
          </svg>
        </button>
      </div>

      {/* Mobile nav */}
      {open ? (
        <nav className="border-t border-gray-200 bg-white px-4 py-3 sm:hidden">
          <div className="flex flex-col gap-2">
            {links.map(({ to, label }) => (
              <a
                key={to || "home"}
                href={href(to)}
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
              >
                {label}
              </a>
            ))}
          </div>
        </nav>
      ) : null}
    </header>
  );
}