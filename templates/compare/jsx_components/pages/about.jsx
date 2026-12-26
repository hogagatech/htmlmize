import Navbar from "/components/main/Navbar"
import Footer from "/components/main/Footer"
import { useState, useEffect, useRef, useMemo } from "htmlmize"

export const rendering = "interactive"
export const getTranslations = [];

export default function About({ href }) {
  return (
    <>
    
      <Navbar href={href} />
        <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
          <h1 className="text-3xl font-bold tracking-tight text-gray-900">About</h1>
          <p className="mt-2 text-base text-gray-600">
            Learn more about who we are and what we do.
          </p>

          <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="text-xl font-semibold text-gray-900">Our mission</h2>
            <p className="mt-2 text-sm text-gray-600">
              We build simple, fast, and accessible tools for everyone.
            </p>
          </section>
        </main>
      <Footer />
    </>
  )
}