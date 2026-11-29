"use client"

import { usePathname } from "next/navigation"
import { useMemo, useSyncExternalStore } from "react"
import type { ReactNode } from "react"
import { LanguagesProvider } from "@qticaret/ui/hooks/use-languages"
import { useRouteLocale } from "@qticaret/ui/hooks/use-route-locale"
import { alternatesIn, languageLinksOf } from "@qticaret/ui/lib/languages"
import type { LanguageAlternates, LanguageSetup } from "@qticaret/ui/lib/languages"

const NO_ALTERNATES: LanguageAlternates = {}

// The head's hreflang links change as Next swaps a page's metadata in
function watchHead(change: () => void): () => void {
  const observer = new MutationObserver(change)
  observer.observe(document.head, { childList: true, subtree: true, attributes: true })
  return () => {
    observer.disconnect()
  }
}

let lastKey = ""
let lastSet: LanguageAlternates = NO_ALTERNATES

/** The head's hreflang set, the same object while it reads the same (a store's snapshot). */
function headAlternates(): LanguageAlternates {
  const found = alternatesIn(document, window.location.origin)
  const key = JSON.stringify(found)
  if (key !== lastKey) {
    lastKey = key
    lastSet = found
  }
  return lastSet
}

const noAlternates = () => NO_ALTERNATES

function noWatch(): () => void {
  return () => undefined
}

/**
 * The page's language links for the theme's switcher and band (docs/24
 * B-6), from its address as the browser shows it (`/en/cart`) and the
 * route map; a record page's from its `<head>` hreflang set once the
 * page's script runs (the server's HTML links it to the language's home,
 * which B's 404 for untranslated records makes the only true target).
 * Nothing at all while the shop serves one language.
 */
export function LanguageLinks({ setup, children }: { setup: LanguageSetup; children: ReactNode }) {
  const pathname = usePathname()
  const current = useRouteLocale()
  const alternates = useSyncExternalStore(
    // A single-language shop has no links to keep up to date
    setup.locales.length === 0 ? noWatch : watchHead,
    headAlternates,
    noAlternates
  )
  const value = useMemo(
    () => ({
      current,
      links:
        setup.locales.length === 0
          ? []
          : languageLinksOf(pathname, current, setup.locales, alternates),
      band: setup.band,
    }),
    [pathname, current, setup, alternates]
  )
  return <LanguagesProvider value={value}>{children}</LanguagesProvider>
}
