import { CATALOG_LOCALE } from "./locales"
import { RESERVED_ROOT_PREFIXES, isLocaleRoot, isStorefrontKept } from "./paths"
import { toSlug } from "./slug"
import type { CategoryUrlStyle, UrlStyle } from "./url-patterns"

/**
 * Record paths in a language other than the default (docs/24 §3 C3,
 * §7 K10, K11). Stored like Turkish ones, without the language prefix
 * (`/product/chef-knife` is served at `/en/product/chef-knife`), in the
 * shop's URL style, with that language's prefix words. A record has such
 * a path only once someone set its slug there: never the Turkish slug.
 */

/** A language's words for the record prefixes and the blog's archives. */
interface LocaleWords {
  product: string
  category: string
  brand: string
  collection: string
  blog: string
  blogCategory: string
  blogTag: string
  blogAuthor: string
}

interface LocalePathRules {
  words: LocaleWords
  /**
   * The root segments the storefront serves itself in this language: its
   * system pages' roots in the route map's column (`packages/ui/src/routes.ts`,
   * `/en/cart` → `cart`) and the record prefixes; a test holds them to the map.
   */
  roots: ReadonlySet<string>
}

const ENGLISH_WORDS: LocaleWords = {
  product: "product",
  category: "category",
  brand: "brand",
  collection: "collection",
  blog: "blog",
  // The route map's blog archives: `/en/blog/category`, `/en/blog/tagged`, `/en/blog/author`
  blogCategory: "category",
  blogTag: "tagged",
  blogAuthor: "author",
}

/**
 * Every prefixed language (`LOCALE_ROOTS`) has an entry; a test holds the
 * two lists together, so a new language is refused until its words are here.
 */
export const LOCALE_PATH_RULES: Readonly<Record<string, LocalePathRules>> = {
  en: {
    words: ENGLISH_WORDS,
    roots: new Set([
      // The storefront's own lists, the search and the sale page
      "shop",
      "sale",
      "categories",
      "brands",
      "reviews",
      "search",
      // The cart, paying, the account and orders
      "cart",
      "checkout",
      "pay",
      "account",
      "orders",
      // Legal texts, a draft's preview, the token links, the cookie choices
      "policies",
      "preview",
      "subscription",
      "stock-alert",
      "cookie-preferences",
      "maintenance",
      "gift-card",
    ]),
  },
}

/** Root segments of the backend's own paths: kept in every language (`RESERVED_ROOT_SEGMENTS`). */
export const BACKEND_ROOT_SEGMENTS: readonly string[] = [
  "admin",
  "app",
  "api",
  "auth",
  "health",
  "hooks",
  "static",
  "store",
]

const rulesOf = (locale: string): LocalePathRules | undefined =>
  Object.hasOwn(LOCALE_PATH_RULES, locale) ? LOCALE_PATH_RULES[locale] : undefined

/** The record prefixes a language's paths may start with (`/product/x`). */
function recordPrefixes(words: LocaleWords): ReadonlySet<string> {
  return new Set([words.product, words.category, words.brand, words.collection, words.blog])
}

function isKeptRoot(rules: LocalePathRules, segment: string): boolean {
  return (
    rules.roots.has(segment) ||
    recordPrefixes(rules.words).has(segment) ||
    BACKEND_ROOT_SEGMENTS.includes(segment) ||
    RESERVED_ROOT_PREFIXES.some((prefix) => segment.startsWith(prefix)) ||
    isLocaleRoot(segment)
  )
}

/**
 * `isStorefrontKept` in `locale`: Turkish (and a language with no rules
 * here) as before; another language by its own roots, so an English record
 * may not take `/cart` nor `/blog/tagged`, and `/sepet` is a plain slug there.
 */
export function isStorefrontKeptIn(locale: string, path: string): boolean {
  const rules = locale === CATALOG_LOCALE ? undefined : rulesOf(locale)
  if (!rules) {
    return isStorefrontKept(path)
  }
  const { words } = rules
  const blogKept = [words.blogCategory, words.blogTag, words.blogAuthor].map(
    (word) => `/${words.blog}/${word}`
  )
  if (blogKept.includes(path)) {
    return true
  }
  const segments = path.split("/").slice(1)
  const first = segments[0] ?? ""
  if (!isKeptRoot(rules, first)) {
    return false
  }
  return segments.length === 1 || !recordPrefixes(words).has(first)
}

/** Whether `path` starts in a root `locale` keeps, record prefixes included (a nested category's check). */
export function startsInReservedRootIn(locale: string, path: string): boolean {
  const rules = rulesOf(locale)
  return rules ? isKeptRoot(rules, path.split("/")[1] ?? "") : false
}

export interface LocaleUrlStyles {
  product: UrlStyle
  category: CategoryUrlStyle
  brand: UrlStyle
}

/**
 * A record's path in `locale` from its slugs there: a category's from the
 * root down to itself (the prefixed and nested styles carry the tree),
 * any other record's its own slug. A landing page's is its category's path
 * and its slug (`landingPathIn`). Null for a type with no path of its own.
 */
export function recordPathIn(
  locale: string,
  entityType: string,
  slugs: readonly string[],
  styles: LocaleUrlStyles
): string | null {
  const rules = rulesOf(locale)
  const own = slugs.at(-1)
  if (!rules || own === undefined) {
    return null
  }
  const { words } = rules
  switch (entityType) {
    case "product":
      return styles.product === "flat" ? `/${own}` : `/${words.product}/${own}`
    case "product_category":
      return styles.category === "flat"
        ? `/${own}`
        : styles.category === "nested"
          ? `/${slugs.join("/")}`
          : `/${words.category}/${slugs.join("/")}`
    case "brand":
      return styles.brand === "flat" ? `/${own}` : `/${words.brand}/${own}`
    case "product_collection":
      return `/${words.collection}/${own}`
    case "page":
      return `/${own}`
    case "post":
      return `/${words.blog}/${own}`
    case "post_category":
      return `/${words.blog}/${words.blogCategory}/${own}`
    case "post_tag":
      return `/${words.blog}/${words.blogTag}/${own}`
    case "post_author":
      return `/${words.blog}/${words.blogAuthor}/${own}`
    default:
      return null
  }
}

/** A landing page's path: its category's path in the language and its own slug. */
export const landingPathIn = (categoryPath: string, slug: string): string =>
  `${categoryPath}/${slug}`

/** A record's slug in a language: the last segment of its path there. */
export const slugOfPath = (path: string): string => path.split("/").at(-1) ?? ""

/**
 * A slug suggestion from a title in any language (an English product name,
 * an AI draft's title, C7): the same rules as Turkish slugs, letters
 * transliterated to ASCII. "" when no letter is left: the caller asks for one.
 */
export const slugFromTitle = (title: string): string => toSlug(title)
