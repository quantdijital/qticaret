import { PREFIXED_LOCALES, ROUTES } from "@qticaret/ui/routes"
import type { PrefixedLocale, RouteKey } from "@qticaret/ui/routes"
import { ACCENT_FONT_FILES, FONT_FILES } from "../../app/fonts"
import { prefixedPathOf } from "./locale-prefix"

type RootOf<P extends string> = P extends `/${infer Root}/${string}`
  ? Root
  : P extends `/${infer Root}`
    ? Root
    : never

/** A route's Turkish root segment (`cart` → `sepet`), from the route map (`@qticaret/ui/routes`). */
const rootOf = <K extends RouteKey>(key: K) =>
  ROUTES[key].tr.split("/")[1] as RootOf<(typeof ROUTES)[K]["tr"]>

/**
 * The storefront's own pages (backend `lib/seo/paths.ts`): they never go
 * through resolve, and their addresses carry ids and tokens whose case
 * matters, so URL normalisation leaves their case alone. The pages' roots
 * come from the route map; a literal here is a root with no page of its own.
 */
export const SYSTEM_ROOTS = [
  rootOf("cart"),
  rootOf("checkout"),
  rootOf("account"),
  "giris",
  "kayit",
  "cikis",
  rootOf("search"),
  rootOf("orderLookup"),
  rootOf("legal"),
  rootOf("preview"),
  // A message's token links (adr/0038 Ek 2026-11-02) and the cookie choices (D9)
  rootOf("subscription"),
  rootOf("stockAlert"),
  rootOf("cookiePreferences"),
  // The maintenance bypass link's page (adr/0053)
  rootOf("maintenance"),
  // A gift card's balance (adr/0025 Ek 2026-11-03): the backend must reserve it too
  rootOf("giftCard"),
  // A payment link's page, `/ode/<token>` (adr/0051): its token's case matters
  rootOf("pay"),
  // The storefront's own route handlers (`/api/yenile`, the live search's `/api/search/suggest`):
  // never a record (the backend reserves `api`), never a 404 to report
  "api",
  // The panel shortcut (owner decision 2026-11-29): a redirect to the platform's panel entry
  "yonetim",
  "admin",
] as const

/**
 * The language roots (backend `LOCALE_ROOTS`, docs/24 §3 "0"): the route
 * map's prefixed languages (`/en`), and `/en-xx` for a later second market.
 * Deliberately not in `SYSTEM_ROOTS`: while the shop has not turned a
 * language on, `/en/...` answers as any unknown address does (resolve
 * asked, case normalised, a 404); a language turned on is read after its
 * prefix (the `enabled` argument below, docs/24 B-2). Not every ISO 639-1
 * code: Turkish slugs like `su`, `et`, `ay` are codes too.
 */
export const LOCALE_ROOTS = PREFIXED_LOCALES

/**
 * A prefixed language's system roots: the same pages' roots in its column
 * of the route map (`sepet` → `cart`). The literals of `SYSTEM_ROOTS` (the
 * route handlers, roots with no page) have no counterpart: under a prefix
 * they are unknown addresses.
 */
const PREFIXED_SYSTEM_ROOTS: ReadonlyMap<PrefixedLocale, ReadonlySet<string>> = new Map(
  PREFIXED_LOCALES.map((locale): [PrefixedLocale, ReadonlySet<string>] => [
    locale,
    new Set(
      (Object.keys(ROUTES) as RouteKey[])
        .filter((key) => {
          const [, root, deeper] = ROUTES[key].tr.split("/")
          return deeper === undefined && (SYSTEM_ROOTS as readonly string[]).includes(root ?? "")
        })
        .map((key) => (ROUTES[key][locale] as string).split("/")[2] ?? "")
    ),
  ])
)

/**
 * Index pages the storefront makes itself under a reserved root (backend
 * `RESERVED_ROOT_SEGMENTS`): exactly these paths skip resolve; the records
 * under them (`/blog/{handle}`) still go through it. `/kampanyalar` is
 * reserved too, but resolve answers it (`sale`: its listing query, its
 * seo object), so it is no index of ours.
 */
export const STOREFRONT_INDEXES = [
  ROUTES.blog.tr,
  ROUTES.shop.tr,
  ROUTES.reviews.tr,
  // Every category, every brand (docs/20 "sayfalar")
  ROUTES.categories.tr,
  ROUTES.brands.tr,
] as const

/**
 * Deeper paths the storefront keeps (backend `RESERVED_PATHS`): the blog's
 * archive prefixes (adr/0019 ek 2026-11-03). No post takes `kategori` or
 * `etiket` as its handle; the archives under them
 * (`/blog/kategori/{handle}`) go through resolve.
 */
export const BLOG_ARCHIVE_PREFIXES = {
  category: ROUTES.blogCategory.tr,
  tag: ROUTES.blogTag.tr,
} as const

/**
 * Names a file would have here: the app's metadata files (Next's names),
 * a self-hosted face's (`app/fonts.css`, a content hash in each name) and
 * a provider's mark's (`public/marks/`). The proxy answers every such name
 * itself (`fileResponse`): never a page, so never one of the root layout's
 * Server Actions, whether or not a file lives there.
 */
const METADATA_NAMES: readonly string[] = [
  "/favicon.ico",
  "/icon.svg",
  "/apple-icon.png",
  "/manifest.webmanifest",
]
const FONT_NAME = /^\/fonts\/[a-z-]+\.[0-9a-f]{10}\.woff2$/
const MARK_NAME = /^\/marks\/[a-z_]+\.(?:svg|png)$/

export const isFileName = (pathname: string): boolean =>
  METADATA_NAMES.includes(pathname) || FONT_NAME.test(pathname) || MARK_NAME.test(pathname)

// The providers' marks in the footer (card-extras `MARK_LOGOS`): `public/marks/`, by the spec
const MARK_FILES = [
  "amex.svg",
  "aras.svg",
  "havale.svg",
  "iyzico.svg",
  "mastercard.svg",
  "paytr.png",
  "ptt.png",
  "surat.png",
  "troy.svg",
  "visa.png",
  "yurtici.svg",
] as const

/**
 * The files that live at those names, exactly (the spec reads `public/`
 * and `app/`): the app's icon (`app/icon.svg`), every face `fonts.ts`
 * lists and every mark. Never a page: no resolve, no 404 report, no
 * maintenance page. Any other file name is a 404 the proxy gives itself.
 */
export const SERVED_FILES: ReadonlySet<string> = new Set([
  "/icon.svg",
  ...Object.values(FONT_FILES).flat(),
  // The accent faces (a hand note's), fetched only when a note is drawn in one
  ...Object.values(ACCENT_FONT_FILES).flat(),
  ...MARK_FILES.map((file) => `/marks/${file}`),
])

export const isStaticFile = (pathname: string): boolean => SERVED_FILES.has(pathname)

export const isStorefrontIndex = (pathname: string): boolean =>
  (STOREFRONT_INDEXES as readonly string[]).includes(pathname)

/**
 * Whether a path is one of the storefront's own pages. `enabled`: the
 * languages the shop turned on (`enabledLocales`); a path under one is
 * read after its prefix, against that language's roots (`/en/cart`).
 */
export function isSystemPath(pathname: string, enabled: readonly string[] = []): boolean {
  const prefixed = prefixedPathOf(pathname, enabled)
  const first = (prefixed?.rest ?? pathname).split("/")[1]?.toLowerCase() ?? ""
  return prefixed
    ? (PREFIXED_SYSTEM_ROOTS.get(prefixed.locale)?.has(first) ?? false)
    : (SYSTEM_ROOTS as readonly string[]).includes(first)
}

/**
 * The pages a crawler reads: the home page, the storefront's lists, every
 * record's page and the site search. Never the cart, checkout, account,
 * a token link or a route handler (a payment's return must always land).
 */
export const isCataloguePage = (pathname: string, enabled: readonly string[] = []): boolean =>
  !isSystemPath(pathname, enabled) ||
  pathname === ROUTES.search[prefixedPathOf(pathname, enabled)?.locale ?? "tr"]

/**
 * The query addresses an old platform answered at the home page and on
 * its lists (adr/0059; WordPress's `/?p=12`, `/?s=`, `/blog?paged=2`).
 * Only with one of them do the home page and the storefront's own lists
 * ask resolve, so the backend can send the visitor on; never otherwise.
 */
const OLD_HOME_QUERY = new Set([
  "p",
  "page_id",
  "post",
  "paged",
  "product-page",
  "product",
  "product_cat",
  "product_tag",
  "tag",
  "category_name",
  "cat",
  "s",
  "post_type",
  "attachment_id",
  "feed",
  "m",
  "author",
  "year",
  "monthnum",
])
const OLD_LIST_QUERY = new Set(["paged", "product-page"])

/** Whether the proxy asks resolve about a page view at this address (docs/13 §4). */
export function resolvesAt(
  pathname: string,
  search: string,
  enabled: readonly string[] = []
): boolean {
  // Under a turned-on language: no record has an address there before phase C (docs/24 K10)
  if (isSystemPath(pathname) || prefixedPathOf(pathname, enabled)) {
    return false
  }
  if (pathname !== "/" && !isStorefrontIndex(pathname)) {
    return true
  }
  const old = pathname === "/" ? OLD_HOME_QUERY : OLD_LIST_QUERY
  return [...new URLSearchParams(search).keys()].some((key) => old.has(key))
}

/** Files the backend makes and the storefront serves at its root (docs/13 §6, F15.9). */
export function backendFile(pathname: string): string | null {
  if (pathname === "/robots.txt") {
    return "/store/seo/robots"
  }
  // Another language's files carry its code (`/sitemap-products-en-1.xml`, docs/24 K20)
  if (/^\/sitemap(?:-[a-z]+(?:-[a-z]{2}){0,2}-\d{1,4})?\.xml$/.test(pathname)) {
    return `/store/seo/sitemaps${pathname}`
  }
  if (pathname === "/.well-known/security.txt") {
    return "/store/seo/security"
  }
  return null
}

/**
 * The one address a path should have (docs/13 §2.2): no repeated slashes,
 * no trailing slash, no `index.html`, lower case outside the storefront's
 * own pages. Null when the path is already so; a 301 goes there otherwise.
 */
export function normalizedPath(pathname: string, enabled: readonly string[] = []): string | null {
  let path = pathname.replace(/\/{2,}/g, "/")
  path = path.replace(/\/index\.html?$/i, "/")
  if (path.length > 1) {
    path = path.replace(/\/+$/, "")
  }
  // A turned-on language's prefix in lower case; the rest as a path in that language
  const prefixed = prefixedPathOf(path, enabled)
  if (prefixed) {
    path = `/${prefixed.locale}${prefixed.rest === "/" ? "" : prefixed.rest}`
  }
  if (!isSystemPath(path, enabled)) {
    path = path.toLowerCase()
  }
  if (path === "") {
    path = "/"
  }
  return path === pathname ? null : path
}

/**
 * The 301 to the shop's one host (docs/13 §2.2), or null when the request
 * is already there or no host is set. The request's host comes as sent,
 * port and case aside; the target is always https.
 */
export function canonicalHostRedirect(
  requestHost: string | null,
  canonicalHost: string | null,
  pathAndSearch: string
): string | null {
  if (!canonicalHost || !requestHost) {
    return null
  }
  const host = requestHost.trim().toLowerCase().replace(/:\d+$/, "")
  return host === canonicalHost ? null : `https://${canonicalHost}${pathAndSearch}`
}

const INDEXNOW_FILE = /^\/([A-Za-z0-9-]{8,128})\.txt$/

/** The IndexNow key file's answer (`/{key}.txt`, docs/13 §6): the key, when the path names it. */
export function indexNowFile(pathname: string, key: string | null): string | null {
  const match = INDEXNOW_FILE.exec(pathname)
  return key && match?.[1] === key ? key : null
}
