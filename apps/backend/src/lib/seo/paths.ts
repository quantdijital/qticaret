/**
 * Root segments the storefront keeps for itself (docs/13 §2.2): the
 * prefixes of the prefixed URL style and the system pages. With the flat
 * style a product, category or page slug sits at the root, so no record may
 * take one of these as its whole path (`/arama`, `/sepet`); deeper paths
 * (`/kategori/bicak`) are what the prefixes are for.
 */
export const RESERVED_ROOT_SEGMENTS: ReadonlySet<string> = new Set([
  // URL style prefixes
  "urun",
  "kategori",
  "marka",
  "koleksiyon",
  "blog",
  // Storefront system pages; robots.txt keeps several of them out (S9 default)
  "arama",
  "sepet",
  "odeme",
  "hesap",
  "giris",
  "kayit",
  "cikis",
  // An order's page, the shop's legal texts, the whole catalogue (F18 D7, D10, D4)
  "siparis",
  "yasal",
  "magaza",
  "yorumlar",
  // The products on sale now (adr/0019 ek 2026-11-03)
  "kampanyalar",
  // Every category and every brand, as indexes (docs/20 "sayfalar")
  "kategoriler",
  "markalar",
  // A draft's signed preview (F18)
  "onizleme",
  // A message's token links (adr/0038 Ek 2026-11-02) and the cookie choices (F18 D9)
  "abonelik",
  "stok-bildirimi",
  "cerez-tercihleri",
  // The maintenance bypass link's page (adr/0053)
  "bakim",
  // A gift card's balance, `/hediye-karti/bakiye` (adr/0025 Ek 2026-11-03)
  "hediye-karti",
  // A payment link's page, `/ode/<token>` (adr/0051)
  "ode",
  // The shop's panel shortcut, `/yonetim` (and `/admin`): a redirect to the platform's panel entry
  "yonetim",
  // Backend paths, should a proxy put them on the storefront's host (F16)
  "admin",
  "app",
  "api",
  "auth",
  "health",
  "hooks",
  "static",
  "store",
])

/**
 * Deeper paths the storefront keeps: the blog's archive prefixes (adr/0019
 * ek 2026-11-03) and its authors' (adr/0060), so no post takes `kategori`,
 * `etiket` or `yazar` as its handle.
 */
export const RESERVED_PATHS: ReadonlySet<string> = new Set([
  "/blog/kategori",
  "/blog/etiket",
  "/blog/yazar",
])

/**
 * Root segments the crawlers' files start with (`/robots.txt`,
 * `/sitemap.xml`, `/sitemap-urunler-1.xml`): no record's path at the root
 * starts so, whatever follows (adr/0061 Ek C15 review L3). A page there
 * would look like those files to a crawler and to the storefront's rules.
 */
export const RESERVED_ROOT_PREFIXES: readonly string[] = ["sitemap", "robots"]

/**
 * The storefront's language roots (docs/24 §3 "0", §5 row 1): Turkish has
 * no prefix, another language lives under its code (`/en/...`), and a
 * second market of it under `<code>-<market>` (`/en-eu/...`). A language
 * is one more line here; it is reserved before it is switched on, so no
 * record holds its root when its pages arrive.
 *
 * Not every ISO 639-1 code: Turkish slugs are short words that are also
 * language codes (`su`, `et`, `ay`, `ev`); reserving them all would take
 * real addresses from shops for languages they never sell in.
 */
// Equal to `STOREFRONT_EXTRA_LOCALES` in `@qticaret/types/locale` (catalog-locale test)
export const LOCALE_ROOTS: readonly string[] = ["en"]

const LOCALE_MARKET_ROOT = new RegExp(`^(?:${LOCALE_ROOTS.join("|")})-[a-z]{2}$`)

/** Whether `segment` (`en`, `en-eu`) is a storefront language root. */
export const isLocaleRoot = (segment: string): boolean =>
  LOCALE_ROOTS.includes(segment) || LOCALE_MARKET_ROOT.test(segment)

/** Whether `path` (`/en`, `/en/x`, `/en-eu/x`) lies under a language root, at any depth. */
export const startsInLocaleRoot = (path: string): boolean => isLocaleRoot(path.split("/")[1] ?? "")

/**
 * Whether a root segment is one the storefront keeps: a reserved word, a
 * crawler file's name (`sitemap…`) or a language root.
 */
export function isReservedRootSegment(segment: string): boolean {
  return (
    RESERVED_ROOT_SEGMENTS.has(segment) ||
    RESERVED_ROOT_PREFIXES.some((prefix) => segment.startsWith(prefix)) ||
    isLocaleRoot(segment)
  )
}

/** Whether `path` (`/arama`) is a path the storefront keeps for itself. */
export function isReservedPath(path: string): boolean {
  if (RESERVED_PATHS.has(path)) {
    return true
  }
  const segments = path.split("/").slice(1)
  return segments.length === 1 && isReservedRootSegment(segments[0] ?? "")
}

/**
 * Whether `path` starts in a root segment the storefront keeps
 * (`/sepet/x`, `/yasal/x`, `/en/x`): its own routes answer there whatever
 * the registry holds. A nested category path (adr/0017 Ek 2026-11-23) may
 * not, at any depth; the prefixed styles' paths are what the prefixes are for.
 */
export function startsInReservedRoot(path: string): boolean {
  return isReservedRootSegment(path.split("/")[1] ?? "")
}

/**
 * The reserved roots records live under (docs/13 §2.2): the URL styles'
 * prefixes and the blog's. Every other reserved root is the storefront's
 * own, at any depth.
 */
export const RECORD_PREFIXES: ReadonlySet<string> = new Set([
  "urun",
  "kategori",
  "marka",
  "koleksiyon",
  "blog",
])

/**
 * Whether a record may not hold `path` because the storefront keeps it:
 * a reserved path, or a deeper one under a reserved root that is no
 * record prefix (`/sepet/x`, `/yasal/x`; `/kategori/x` is a record's).
 */
export function isStorefrontKept(path: string): boolean {
  if (isReservedPath(path)) {
    return true
  }
  const first = path.split("/")[1] ?? ""
  return startsInReservedRoot(path) && !RECORD_PREFIXES.has(first)
}

/**
 * How the storefront's own pages are indexed (docs/13 §6, §7): search
 * results stay out of the index but their links are followed; the rest
 * are nobody's search result. robots.txt keeps several of them out too.
 */
export const SYSTEM_PAGES: readonly {
  path: string
  robots: "noindex,follow" | "noindex,nofollow"
}[] = [
  { path: "/arama", robots: "noindex,follow" },
  // The cookie choices: no one's search result, its links (the policy) may be followed
  { path: "/cerez-tercihleri", robots: "noindex,follow" },
  ...[
    "sepet",
    "odeme",
    "hesap",
    "giris",
    "kayit",
    "cikis",
    "onizleme",
    // A message's token links (adr/0038 Ek 2026-11-02)
    "abonelik",
    "stok-bildirimi",
    // The maintenance bypass link (adr/0053)
    "bakim",
    // A payment link's token page (adr/0051)
    "ode",
  ].map((segment) => ({
    path: `/${segment}`,
    robots: "noindex,nofollow" as const,
  })),
]
