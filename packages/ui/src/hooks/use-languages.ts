"use client"

import { createContext, createElement, useContext, useState } from "react"
import type { ReactNode } from "react"
import { suggestedLocale, isBotAgent } from "../lib/languages"
import type { LanguageBandWords, LanguageLink, LanguageSetup } from "../lib/languages"
import { ROUTE_DEFAULT_LOCALE } from "../routes"
import type { RouteLocale } from "../routes"
import { useHydrated } from "./use-hydrated"

/** What the frame's switcher and band read (docs/24 B-6). */
export interface LanguagesValue {
  current: RouteLocale
  /** One per language the shop serves; none while it serves one: no switcher, no band. */
  links: readonly LanguageLink[]
  band: LanguageSetup["band"]
}

const NONE: LanguagesValue = { current: ROUTE_DEFAULT_LOCALE, links: [], band: null }

const LanguagesContext = createContext<LanguagesValue>(NONE)

/** The storefront's frame gives the page's language links (worked out from its address). */
export function LanguagesProvider({
  value,
  children,
}: {
  value: LanguagesValue
  children: ReactNode
}) {
  return createElement(LanguagesContext.Provider, { value }, children)
}

/** The page's language links; none outside a provider (a test, a preview without languages). */
export const useLanguages = (): LanguagesValue => useContext(LanguagesContext)

/** Where closing the band is remembered: only the band hides, nothing else reads it (K24). */
export const BAND_CLOSED_KEY = "qt-language-band"

function closedBefore(): boolean {
  try {
    return window.localStorage.getItem(BAND_CLOSED_KEY) === "closed"
  } catch {
    return false
  }
}

function rememberClosed(): void {
  try {
    window.localStorage.setItem(BAND_CLOSED_KEY, "closed")
  } catch {
    // Storage refused (a private window): the band closes for this page only
  }
}

/** The band to draw: the suggested language's link and words, and its close. */
export interface LanguageSuggestion {
  link: LanguageLink
  words: LanguageBandWords
  close: () => void
}

/**
 * The suggestion band (docs/24 §5 row 1): only in the browser after the
 * page's script took over (never in the server's HTML), never for a
 * crawler's user agent, only when the visitor's browser asks for another
 * language the shop serves, and not after the visitor closed it. Closing
 * hides the band and remembers that; it never changes the address or the
 * language, and nothing ever redirects.
 */
export function useLanguageSuggestion(): LanguageSuggestion | null {
  const { current, links, band } = useLanguages()
  const hydrated = useHydrated()
  const [closed, setClosed] = useState(false)
  if (!hydrated || closed || band === null || links.length < 2) {
    return null
  }
  if (isBotAgent(navigator.userAgent) || closedBefore()) {
    return null
  }
  const browser = navigator.languages.length > 0 ? navigator.languages : [navigator.language]
  const locale = suggestedLocale(browser, current, links)
  const link = links.find((each) => each.locale === locale)
  const words = locale === null ? undefined : band[locale]
  if (!link || !words) {
    return null
  }
  return {
    link,
    words,
    close: () => {
      rememberClosed()
      setClosed(true)
    },
  }
}
