import type { Metadata } from "next"
import type { SeoPayload } from "@qticaret/types"

/**
 * The canonical and the page's language versions (docs/24 §7 K6, K7):
 * `<link rel="alternate" hreflang>` in `<head>` only, never an HTTP `Link`
 * header, and only beside the page's own canonical (the backend sends the
 * set only then; a set without one is not printed). None on a one-language
 * shop, so its `<head>` is as it was.
 */
function alternatesOf(seo: SeoPayload): Metadata["alternates"] {
  if (!seo.canonical) {
    return null
  }
  const links = seo.hreflang.filter((link) => link.locale !== "" && link.url !== "")
  return links.some((link) => link.url === seo.canonical)
    ? {
        canonical: seo.canonical,
        languages: Object.fromEntries(links.map((link) => [link.locale, link.url])),
      }
    : { canonical: seo.canonical }
}

/**
 * The backend's `seo` object as Next's metadata, printed in the first
 * HTML's <head> (`htmlLimitedBots: /.*\/`; docs/13 §1). Nothing is made up
 * here: no title template, no description of our own, no canonical when
 * the backend has none (its host is not set yet).
 */
export function metadataOf(seo: SeoPayload): Metadata {
  const image = seo.openGraph.image
  return {
    title: { absolute: seo.title },
    description: seo.description === "" ? null : seo.description,
    alternates: alternatesOf(seo),
    robots: seo.robots,
    openGraph: {
      title: seo.openGraph.title,
      description: seo.openGraph.description,
      // Next has no "product": a product page writes its own og:type (screens/product.tsx)
      ...(seo.openGraph.type === "product"
        ? {}
        : { type: seo.openGraph.type === "article" ? ("article" as const) : ("website" as const) }),
      siteName: seo.openGraph.siteName,
      locale: "tr_TR",
      ...(seo.openGraph.url ? { url: seo.openGraph.url } : {}),
      ...(image
        ? {
            images: [
              { url: image, ...(seo.openGraph.imageAlt ? { alt: seo.openGraph.imageAlt } : {}) },
            ],
          }
        : {}),
    },
    twitter: {
      card: seo.twitter.card,
      title: seo.twitter.title,
      description: seo.twitter.description,
      ...(seo.twitter.image ? { images: [seo.twitter.image] } : {}),
    },
  }
}

/** A page with no seo object of its own (cart, account): its robots value only. */
export const robotsOnly = (robots: SeoPayload["robots"], title: string): Metadata => ({
  title: { absolute: title },
  robots,
})
