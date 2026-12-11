import type { LayoutPreview } from "@/features/storefront/api/layout"

const configured = import.meta.env.VITE_STOREFRONT_ORIGIN?.trim()

/**
 * Where the storefront runs, for the preview frame: `VITE_STOREFRONT_ORIGIN`,
 * else the storefront's dev server while developing; none in a build
 * without it, where the link the server signs (on the shop's canonical
 * host) is used as it is.
 */
export const STOREFRONT_ORIGIN: string | null = configured
  ? configured.replace(/\/+$/, "")
  : import.meta.env.DEV
    ? "http://localhost:8000"
    : null

const ABSOLUTE = /^https?:\/\//
/** The storefront's default language: its preview address as the backend signs it. */
const DEFAULT_PREVIEW_LOCALE = "tr"

/** An address's origin when it is an http(s) one, else null. */
function httpOrigin(address: string | null | undefined): string | null {
  if (!address || !ABSOLUTE.test(address)) {
    return null
  }
  try {
    return new URL(address).origin
  } catch {
    return null
  }
}

// Only while developing: a build's `VITE_STOREFRONT_ORIGIN` is the editor's frame, not this link
const DEV_HOME = import.meta.env.DEV ? STOREFRONT_ORIGIN : null

/**
 * Where "Mağazayı görüntüle" goes: the shop's canonical host when one is
 * set, else the address the backend says the storefront has
 * (`storefront_url` beside the SEO settings, from its own configuration),
 * else, while developing, the storefront the panel already frames. Each an
 * http(s) origin only; null when none is known (no button).
 */
export function storefrontHome(
  canonicalHost: string | null | undefined,
  served: string | null | undefined,
  fallback: string | null = DEV_HOME
): string | null {
  if (canonicalHost) {
    // A host alone: one that reads as more (a path, a user) is none
    const origin = httpOrigin(`https://${canonicalHost}`)
    return origin === `https://${canonicalHost.toLowerCase()}` ? origin : null
  }
  return httpOrigin(served) ?? httpOrigin(fallback)
}

/**
 * The address the frame and the new tab open: the storefront's origin with
 * the signed path, else the server's absolute link (the shop's canonical
 * host, else its platform storefront: `previewLink` in the backend); null
 * when neither is known (no domain bound and no storefront origin
 * configured on the server). With `page`, the
 * storefront shows that page (a product's, a category's) with the draft
 * instead of the home page (`?sayfa=`); with `draftPage`, that content page
 * in draft, which only the editor's own session shows (`&icerik=`, adr/0073 §5).
 */
export function previewAddress(
  preview: Pick<LayoutPreview, "url" | "path">,
  origin: string | null = STOREFRONT_ORIGIN,
  page: string | null = null,
  draftPage: string | null = null,
  locale: string = DEFAULT_PREVIEW_LOCALE
): string | null {
  const params = [
    ...(page ? [`sayfa=${encodeURIComponent(page)}`] : []),
    ...(draftPage ? [`icerik=${encodeURIComponent(draftPage)}`] : []),
  ]
  const query = params.length > 0 ? `?${params.join("&")}` : ""
  if (origin) {
    return `${origin}${previewPathIn(preview.path, locale)}${query}`
  }
  if (!ABSOLUTE.test(preview.url)) {
    return null
  }
  if (locale === DEFAULT_PREVIEW_LOCALE) {
    return `${preview.url}${query}`
  }
  const url = new URL(preview.url)
  url.pathname = previewPathIn(url.pathname, locale)
  return `${url.toString()}${query}`
}

/**
 * The preview's folder in each other storefront language: the storefront's
 * route map (`packages/ui/src/routes.ts`, `preview`), which the panel does
 * not import. A language not here keeps the Turkish address.
 */
const PREVIEW_FOLDERS: Readonly<Record<string, string>> = { en: "/en/preview" }
const TURKISH_FOLDER = /^\/onizleme(?=\/)/

/**
 * The signed preview path (`/onizleme/<token>`) in a storefront language
 * (adr/0089 Ek C5): `/en/preview/<token>`, the storefront drawing the draft
 * with that language's words; Turkish as it is.
 */
export function previewPathIn(path: string, locale: string): string {
  const folder = locale === DEFAULT_PREVIEW_LOCALE ? undefined : PREVIEW_FOLDERS[locale]
  return folder ? path.replace(TURKISH_FOLDER, folder) : path
}
