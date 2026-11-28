import { describe, expect, it } from "vitest"
import { ROUTE_DEFAULT_LOCALE, ROUTE_LOCALES } from "@qticaret/ui/routes"
import { MESSAGES } from "@/lib/i18n"

/**
 * Every language holds every key with the same placeholders (docs/24 B-3):
 * a missing key shows the key itself to a shopper, a lost `{amount}` drops
 * the price from the sentence. A new language's file must pass this too.
 */
const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)/g)].map((match) => match[1] ?? "").sort()

const TURKISH = MESSAGES[ROUTE_DEFAULT_LOCALE]
const OTHERS = ROUTE_LOCALES.filter((locale) => locale !== ROUTE_DEFAULT_LOCALE)

describe("the storefront's words in every language", () => {
  it("has a file for every language", () => {
    for (const locale of ROUTE_LOCALES) {
      expect(Object.keys(MESSAGES[locale]).length).toBeGreaterThan(0)
    }
    expect(OTHERS.length).toBeGreaterThan(0)
  })

  it.each(OTHERS)("%s holds exactly the Turkish keys", (locale) => {
    expect(Object.keys(MESSAGES[locale]).sort()).toEqual(Object.keys(TURKISH).sort())
  })

  it.each(OTHERS)("%s keeps each key's placeholders", (locale) => {
    const messages = MESSAGES[locale]
    const differ = Object.keys(TURKISH).filter(
      (key) => placeholders(TURKISH[key] ?? "").join() !== placeholders(messages[key] ?? "").join()
    )
    expect(differ).toEqual([])
  })

  it.each(OTHERS)("%s leaves no empty text", (locale) => {
    const empty = Object.entries(MESSAGES[locale])
      .filter(([, text]) => text.trim() === "")
      .map(([key]) => key)
    expect(empty).toEqual([])
  })
})
