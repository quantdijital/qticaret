import { readFileSync } from "node:fs"

/**
 * The storefront's own frame words (skip link, header, cart, bottom bar),
 * read from its dictionaries (docs/24 B-3, K22). An English page that
 * still shows one of their Turkish texts left the shell untranslated. The
 * shop's content (menu labels, legal titles, its name) is Turkish until
 * phase C, so only these keys are looked for, not Turkish letters.
 */
export const SHELL_KEYS = [
  "nav.skip_to_content",
  "nav.open_menu",
  "nav.category_menu",
  "nav.account",
  "nav.favorites",
  "nav.bottom.label",
  "nav.bottom.home",
  "nav.bottom.search",
  "cart.title",
  "cart.empty",
  "cart.continue",
  "cart.subtotal",
  "cart.checkout",
  "search.open",
  "footer.back_to_top",
] as const

type Messages = Readonly<Record<string, string>>

const read = (name: string): Messages =>
  JSON.parse(
    readFileSync(new URL(`../../src/lib/i18n/${name}.json`, import.meta.url), "utf8")
  ) as Messages

const TURKISH = read("tr")
const ENGLISH = read("en")

/** The Turkish shell texts an English page must not show (those English writes the same are left out). */
export const TURKISH_SHELL: readonly string[] = SHELL_KEYS.flatMap((key) => {
  const text = TURKISH[key]
  return text && text !== ENGLISH[key] ? [text] : []
})

/** The Turkish shell texts found in a page's title and visible text, none for a sound English page. */
export function turkishShellIn(title: string | null, text: string): string[] {
  const shown = `${title ?? ""}\n${text}`
  return TURKISH_SHELL.filter((phrase) => shown.includes(phrase))
}

/**
 * The namespaces of the storefront's words on a product page (docs/24 C8,
 * K22): its buttons, stock, price lines, add-ons, reviews and payment marks.
 */
export const PRODUCT_NAMESPACES = ["product", "price", "addons", "reviews", "marks"] as const

/** Every word the English dictionary uses ("Program" is English too). */
const ENGLISH_WORDS = new Set(
  Object.values(ENGLISH).flatMap((text) => text.toLowerCase().match(/[\p{L}]+/gu) ?? [])
)

/**
 * The parts of a Turkish text a page shows whatever fills its placeholders:
 * a whole text without one; else each fragment of two words or more and
 * eight letters or more. A lone word counts only from six letters and when
 * English has no such word, so a short one ("Yeni", "indirim" beside a
 * percent) never matches the shop's own Turkish menu (Turkish until phase C).
 */
export function shownParts(text: string): string[] {
  const parts = /\{[^}]+\}/.test(text)
    ? text
        .split(/\{[^}]+\}/)
        .map((part) => part.trim())
        .filter((part) => part.length >= 8 && /\s/.test(part))
    : [text.trim()]
  return parts.filter(
    (part) => /\s/.test(part) || (part.length >= 6 && !ENGLISH_WORDS.has(part.toLowerCase()))
  )
}

/** The Turkish texts of these namespaces an English page must not show (those English writes the same are left out). */
export const turkishTextsOf = (namespaces: readonly string[]): string[] => [
  ...new Set(
    Object.entries(TURKISH).flatMap(([key, text]) =>
      namespaces.includes(key.split(".")[0] ?? "") && text !== ENGLISH[key] ? shownParts(text) : []
    )
  ),
]

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
/** A phrase as a whole: no letter or digit right before or after it. */
const wholePhrase = (phrase: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${escaped(phrase)}(?![\\p{L}\\p{N}])`, "u")

const TURKISH_PRODUCT = turkishTextsOf(PRODUCT_NAMESPACES).map(
  (phrase) => [phrase, wholePhrase(phrase)] as const
)

/** The Turkish product page words found in an English product page's visible text (K22). */
export function turkishProductTextIn(text: string): string[] {
  return TURKISH_PRODUCT.filter(([, pattern]) => pattern.test(text)).map(([phrase]) => phrase)
}
