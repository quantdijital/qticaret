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
