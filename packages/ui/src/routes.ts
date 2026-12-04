import { DEFAULT_LOCALE, STOREFRONT_EXTRA_LOCALES } from "@qticaret/types/locale"

/**
 * The storefront's languages under a prefix (`/en`, docs/24 §3 B): the one
 * list every language check derives from (the proxy's prefix, the route
 * map's columns, the header rules' test). It is `STOREFRONT_EXTRA_LOCALES`
 * (`@qticaret/types/locale`); adding a language (`de`) is that list, a
 * column in `ROUTES` (the type below asks for it) and a messages file; no
 * proxy code. Turkish, the default, is unprefixed and not here. Served only
 * where the shop turned the language on (B-6); until then `/de/...`
 * answers as any unknown address.
 */
export const PREFIXED_LOCALES = STOREFRONT_EXTRA_LOCALES
export type PrefixedLocale = (typeof PREFIXED_LOCALES)[number]

/**
 * The languages an address can carry: the default and every prefixed one.
 * Wider than `Locale` on purpose: `SUPPORTED_LOCALES` is what the platform
 * serves, and a prefixed language is not served until the shop turns it on.
 */
export const ROUTE_LOCALES = [DEFAULT_LOCALE, ...PREFIXED_LOCALES] as const
export type RouteLocale = (typeof ROUTE_LOCALES)[number]

/** Today's language of every link: the default, until B-3 reads the request's. */
export const ROUTE_DEFAULT_LOCALE: RouteLocale = DEFAULT_LOCALE

/** Whether a value is one of the prefixed languages (a path's first segment, a setting's entry). */
export const isPrefixedLocale = (value: string): value is PrefixedLocale =>
  (PREFIXED_LOCALES as readonly string[]).includes(value)

/**
 * The storefront's own pages, one address per language (docs/24 §3 B-1):
 * every link, redirect and path check of a system page takes its path from
 * here, never from a literal. Turkish is unprefixed and is today's URL,
 * unchanged; English sits under `/en` with English names (Shopify's where
 * there is one: `/cart`, `/checkout`, `/account/login`, `/policies/…`,
 * `/blog/…/tagged`). The proxy serves a prefixed address by rewriting it to
 * the Turkish page's folder (B-2), only where the shop turned that language
 * on; until then `/en/...` is a 404.
 *
 * A `:name` segment is a parameter (`routeTo("order", locale, { id })`).
 * Records (products, categories, pages, posts) are not here: their addresses
 * come from the backend's URL registry (docs/13 §2), per language from B-4.
 * Neither are `/api/...` (the route handlers speak no language) nor the
 * proxy's internal rewrite targets (`/_bulunamadi`, `/_kaldirildi`).
 */
export const ROUTES = {
  home: { tr: "/", en: "/en" },
  // The storefront's own lists (`STOREFRONT_INDEXES`) and the site search
  shop: { tr: "/magaza", en: "/en/shop" },
  sale: { tr: "/kampanyalar", en: "/en/sale" },
  categories: { tr: "/kategoriler", en: "/en/categories" },
  brands: { tr: "/markalar", en: "/en/brands" },
  reviews: { tr: "/yorumlar", en: "/en/reviews" },
  search: { tr: "/arama", en: "/en/search" },
  // The blog and its archive prefixes (adr/0019 ek 2026-11-03, adr/0060)
  blog: { tr: "/blog", en: "/en/blog" },
  blogCategory: { tr: "/blog/kategori", en: "/en/blog/category" },
  blogTag: { tr: "/blog/etiket", en: "/en/blog/tagged" },
  blogAuthor: { tr: "/blog/yazar", en: "/en/blog/author" },
  // The cart and paying (D7)
  cart: { tr: "/sepet", en: "/en/cart" },
  cartRestore: { tr: "/sepet/geri-don", en: "/en/cart/restore" },
  checkout: { tr: "/odeme", en: "/en/checkout" },
  checkoutCard: { tr: "/odeme/kart", en: "/en/checkout/card" },
  checkoutStatus: { tr: "/odeme/durum", en: "/en/checkout/status" },
  checkoutReturn: { tr: "/odeme/sonuc", en: "/en/checkout/return" },
  checkoutReturnError: { tr: "/odeme/sonuc/hata", en: "/en/checkout/return/error" },
  // A payment link (adr/0051)
  pay: { tr: "/ode", en: "/en/pay" },
  payLink: { tr: "/ode/:token", en: "/en/pay/:token" },
  // The customer's account (D8)
  account: { tr: "/hesap", en: "/en/account" },
  accountLogin: { tr: "/hesap/giris", en: "/en/account/login" },
  accountRegister: { tr: "/hesap/kayit", en: "/en/account/register" },
  accountVerify: { tr: "/hesap/dogrula", en: "/en/account/verify" },
  accountRecover: { tr: "/hesap/sifre-sifirla", en: "/en/account/recover" },
  accountReset: { tr: "/hesap/sifre-yenile", en: "/en/account/reset" },
  accountOrders: { tr: "/hesap/siparisler", en: "/en/account/orders" },
  // An order from the shop's previous site, read only (adr/0042 §4)
  accountLegacyOrder: {
    tr: "/hesap/siparisler/onceki/:id",
    en: "/en/account/orders/previous/:id",
  },
  accountFavorites: { tr: "/hesap/favoriler", en: "/en/account/favorites" },
  accountAddresses: { tr: "/hesap/adresler", en: "/en/account/addresses" },
  accountProfile: { tr: "/hesap/bilgiler", en: "/en/account/profile" },
  // An order: tracking without an account, its page and its documents (D10)
  orderLookup: { tr: "/siparis", en: "/en/orders" },
  order: { tr: "/siparis/:id", en: "/en/orders/:id" },
  orderVoucher: { tr: "/siparis/:id/voucher", en: "/en/orders/:id/voucher" },
  orderDocument: { tr: "/siparis/:id/belge/:kind", en: "/en/orders/:id/document/:kind" },
  orderInvoice: { tr: "/siparis/:id/fatura", en: "/en/orders/:id/invoice" },
  // The shop's legal texts (adr/0041); the slug is the text's kind
  legal: { tr: "/yasal", en: "/en/policies" },
  legalPage: { tr: "/yasal/:slug", en: "/en/policies/:slug" },
  // A draft's signed preview (F18, adr/0049)
  preview: { tr: "/onizleme", en: "/en/preview" },
  previewPage: { tr: "/onizleme/:token", en: "/en/preview/:token" },
  previewQuickView: { tr: "/onizleme/:token/hizli-bakis", en: "/en/preview/:token/quick-view" },
  // A message's token links (adr/0038 Ek 2026-11-02)
  subscription: { tr: "/abonelik", en: "/en/subscription" },
  subscriptionLeave: { tr: "/abonelik/cik", en: "/en/subscription/unsubscribe" },
  subscriptionConfirm: { tr: "/abonelik/onay", en: "/en/subscription/confirm" },
  stockAlert: { tr: "/stok-bildirimi", en: "/en/stock-alert" },
  stockAlertConfirm: { tr: "/stok-bildirimi/onay", en: "/en/stock-alert/confirm" },
  // The cookie choices without script (D9)
  cookiePreferences: { tr: "/cerez-tercihleri", en: "/en/cookie-preferences" },
  // The maintenance bypass link (adr/0053)
  maintenance: { tr: "/bakim", en: "/en/maintenance" },
  maintenanceBypass: { tr: "/bakim/gir", en: "/en/maintenance/enter" },
  // A gift card's balance (adr/0025 Ek 2026-11-03)
  giftCard: { tr: "/hediye-karti", en: "/en/gift-card" },
  giftCardBalance: { tr: "/hediye-karti/bakiye", en: "/en/gift-card/balance" },
} as const satisfies Record<string, Record<RouteLocale, string>>

export type RouteKey = keyof typeof ROUTES

type ParamNames<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? Name | ParamNames<`/${Rest}`>
  : P extends `${string}:${infer Name}`
    ? Name
    : never

/** The parameters a route's address takes (`order` → `id`). */
export type RouteParamName<K extends RouteKey> = ParamNames<(typeof ROUTES)[K]["tr"]>

/** No argument for a route without parameters; every parameter for one with them. */
export type RouteParamsArg<K extends RouteKey> = [RouteParamName<K>] extends [never]
  ? []
  : [params: Record<RouteParamName<K>, string>]

const PARAM = /:([A-Za-z]+)/g

/**
 * A system page's address in a language: `routeTo("cart", "tr")` is
 * `/sepet`, `routeTo("order", "tr", { id })` is `/siparis/{id}` (each value
 * URI-encoded). A query or a fragment the caller adds after it.
 */
export function routeTo<K extends RouteKey>(
  key: K,
  locale: RouteLocale,
  ...[params]: RouteParamsArg<K>
): string {
  const pattern: string = ROUTES[key][locale]
  const values = (params ?? {}) as Record<string, string | undefined>
  return pattern.replace(PARAM, (_, name: string) => {
    const value = values[name]
    if (value === undefined) {
      throw new Error(`routeTo: "${key}" needs "${name}"`)
    }
    return encodeURIComponent(value)
  })
}

/**
 * A system page's address in today's language (`ROUTE_DEFAULT_LOCALE`):
 * what every theme and the storefront link with until B-3 hands them the
 * request's language, so that change has one place to start from.
 */
export function pathTo<K extends RouteKey>(key: K, ...params: RouteParamsArg<K>): string {
  return routeTo(key, ROUTE_DEFAULT_LOCALE, ...params)
}

/** What a path is: the route, its language and its parameters (decoded). */
export interface RouteMatch {
  key: RouteKey
  locale: RouteLocale
  params: Record<string, string>
}

const PATTERNS = (Object.keys(ROUTES) as RouteKey[]).flatMap((key) =>
  ROUTE_LOCALES.map((locale) => ({
    key,
    locale,
    segments: (ROUTES[key][locale] as string).split("/"),
  }))
)

/**
 * Which system page a path is, in which language (B-2's proxy asks it):
 * the whole path matches a route, a parameter standing for exactly one
 * segment; null for any other path (a record, a deeper path, a query or a
 * trailing slash the caller has not taken off). Case-sensitive.
 */
export function routeOf(pathname: string): RouteMatch | null {
  const parts = pathname.split("/")
  for (const { key, locale, segments } of PATTERNS) {
    if (segments.length !== parts.length) {
      continue
    }
    const params: Record<string, string> = {}
    const matched = segments.every((segment, index) => {
      const part = parts[index] ?? ""
      if (!segment.startsWith(":")) {
        return segment === part
      }
      const value = decodedSegment(part)
      if (value === null) {
        return false
      }
      params[segment.slice(1)] = value
      return true
    })
    if (matched) {
      return { key, locale, params }
    }
  }
  return null
}

function decodedSegment(part: string): string | null {
  if (part === "") {
    return null
  }
  try {
    return decodeURIComponent(part)
  } catch {
    return null
  }
}
