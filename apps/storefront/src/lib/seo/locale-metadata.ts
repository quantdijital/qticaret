import "server-only"
import type { Metadata } from "next"
import { headers } from "next/headers"
import { isPrefixedLocale } from "@qticaret/ui/routes"
import type { PrefixedLocale } from "@qticaret/ui/routes"
import { LOCALE_HEADER } from "./locale-prefix"

/**
 * The prefixed language this page is drawn in (`/en/...`, docs/24 B-2), as
 * the proxy set it; null for the default language. Only the proxy sets the
 * header, after deleting the visitor's (`proxy.ts`).
 */
export async function requestPrefixedLocale(): Promise<PrefixedLocale | null> {
  const value = (await headers()).get(LOCALE_HEADER) ?? ""
  return isPrefixedLocale(value) ? value : null
}

/**
 * A page's metadata as the request's language allows (docs/24 B-2): the
 * Turkish page's as it is; drawn under a prefix, no canonical nor `og:url`
 * (they name the Turkish page, docs/24 §3 B "Kabul") and `noindex` (the
 * site-wide transition of phase B; the proxy also sends `X-Robots-Tag`).
 * B-5 replaces this with the page's own canonical and hreflang.
 */
export async function localeMetadata(metadata: Metadata): Promise<Metadata> {
  if ((await requestPrefixedLocale()) === null) {
    return metadata
  }
  const openGraph = metadata.openGraph ? { ...metadata.openGraph } : null
  if (openGraph) {
    delete openGraph.url
  }
  return { ...metadata, alternates: null, openGraph, robots: "noindex,follow" }
}
