import type { Translate } from "@qticaret/ui"
import { ROUTE_DEFAULT_LOCALE } from "@qticaret/ui/routes"
import type { RouteLocale } from "@qticaret/ui/routes"
import en from "./en.json"
import tr from "./tr.json"

export type MessageKey = keyof typeof tr

/**
 * The storefront's words per language (CLAUDE.md rule 9; docs/24 B-3):
 * one file a language, every key in each (`messages-parity.spec.ts`). A
 * new language in `PREFIXED_LOCALES` needs its file here (the type asks).
 */
export const MESSAGES: Readonly<Record<RouteLocale, Readonly<Record<string, string>>>> = {
  tr,
  en,
}

const made = new Map<RouteLocale, Translate>()

/**
 * The words in one language, saying which (`Translate.locale`). A missing
 * key shows the key itself, which a test catches before a shopper does.
 * The request's are `requestT()` (`./request`); this is for what already
 * knows its language.
 */
export function wordsIn(locale: RouteLocale): Translate {
  const known = made.get(locale)
  if (known) {
    return known
  }
  const messages = MESSAGES[locale]
  const words = Object.assign(
    (key: string, values?: Record<string, string | number>) => {
      const text = messages[key] ?? key
      return values
        ? text.replace(/\{(\w+)\}/g, (match, name: string) => {
            const value = values[name]
            return value === undefined ? match : String(value)
          })
        : text
    },
    { locale }
  ) satisfies Translate
  made.set(locale, words)
  return words
}

/**
 * The Turkish words, fixed: the tests' (they read Turkish output). Pages,
 * screens and views never import it: they take the request's
 * (`requestT()`) or the `t` handed to them (`i18n-imports.spec.ts`).
 */
export const t: Translate = wordsIn(ROUTE_DEFAULT_LOCALE)

/**
 * The words with a product count in the shop's own word (`listing_page.
 * count_word`, "4 tur" for "4 ürün"): category tiles, the menu's counts
 * and every other "{count} ürün"; the plain words while it writes none.
 * The shop writes its word in Turkish (its content, translated from phase
 * C): another language keeps its own word for now.
 */
export function withCountWord(word: string | null | undefined, words: Translate = t): Translate {
  if (!word || (words.locale ?? ROUTE_DEFAULT_LOCALE) !== ROUTE_DEFAULT_LOCALE) {
    return words
  }
  return Object.assign(
    (key: string, values?: Record<string, string | number>) =>
      key === "listing.count"
        ? words("listing.count_word", { ...values, word })
        : words(key, values),
    {
      locale: words.locale ?? ROUTE_DEFAULT_LOCALE,
      ...(words.currency ? { currency: words.currency } : {}),
    }
  ) satisfies Translate
}

/**
 * The words pricing in a currency (docs/24 D1-5): the URL's market's for
 * a page (`requestT()`), a cart's or an order's own where those are shown.
 * Lira, or none, gives the words as they are, so a Turkish page is drawn
 * byte for byte as before.
 */
export function withCurrency(words: Translate, currency: string | null | undefined): Translate {
  const code = currency?.toUpperCase()
  const lira = !code || code === "TRY"
  if (lira && !words.currency) {
    return words
  }
  const locale = words.locale ?? ROUTE_DEFAULT_LOCALE
  const said = (key: string, values?: Record<string, string | number>) => words(key, values)
  return Object.assign(said, lira ? { locale } : { locale, currency: code }) satisfies Translate
}
