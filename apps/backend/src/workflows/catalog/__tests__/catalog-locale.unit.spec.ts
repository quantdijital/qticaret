import { readFileSync } from "node:fs"
import { join } from "node:path"
import { LOCALE_ROOTS } from "../../../lib/seo/paths"
import { CATALOG_LOCALE } from "../entity-paths"

/**
 * `DEFAULT_LOCALE` in `@qticaret/types` owns the platform's default
 * language (docs/24 §3 "0"); the backend's catalogue locale is that value.
 * Read as text: that file is an ES module the backend does not load.
 */
const LOCALE_SOURCE = join(__dirname, "../../../../../../packages/types/src/locale.ts")

describe("CATALOG_LOCALE", () => {
  it("is the platform's DEFAULT_LOCALE", () => {
    const source = readFileSync(LOCALE_SOURCE, "utf8")
    const declared = /export const DEFAULT_LOCALE(?::\s*\w+)?\s*=\s*"([^"]+)"/.exec(source)?.[1]

    expect(declared).toBeDefined()
    expect(CATALOG_LOCALE).toBe(declared)
  })
})

describe("LOCALE_ROOTS", () => {
  it("is the platform's STOREFRONT_EXTRA_LOCALES, in order", () => {
    const source = readFileSync(LOCALE_SOURCE, "utf8")
    const list = /export const STOREFRONT_EXTRA_LOCALES\s*=\s*\[([^\]]*)\]/.exec(source)?.[1]
    const declared = [...(list ?? "").matchAll(/"([^"]+)"/g)].map((match) => match[1])

    expect(declared.length).toBeGreaterThan(0)
    expect([...LOCALE_ROOTS]).toEqual(declared)
  })
})
