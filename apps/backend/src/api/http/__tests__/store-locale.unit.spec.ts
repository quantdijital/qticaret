import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { LOCALE_HEADER, hasLocaleQuery, localeFromQueryOnly } from "../store-locale"

// As Medusa's applyLocale leaves it: `req.locale` set, from the query or the header
const requestOf = (url: string, locale: string | undefined, header?: string) =>
  ({
    originalUrl: url,
    url,
    headers: header === undefined ? {} : { [LOCALE_HEADER]: header },
    locale,
  }) as unknown as MedusaRequest & { locale?: string }

const run = (req: MedusaRequest) => {
  const next = jest.fn()
  localeFromQueryOnly(req, {} as MedusaResponse, next)
  expect(next).toHaveBeenCalledTimes(1)
}

describe("hasLocaleQuery (docs/24 §5 row 6, K24)", () => {
  it.each([
    ["/store/products?locale=en", true],
    ["/store/products?limit=2&locale=en-US", true],
    ["/store/products", false],
    ["/store/products?locale=", false],
    ["/store/products?limit=2", false],
    ["/store/products?xlocale=en", false],
  ] as const)("%s → %s", (target, expected) => {
    expect(hasLocaleQuery(target)).toBe(expected)
  })
})

describe("localeFromQueryOnly", () => {
  it("takes back a locale the x-medusa-locale header gave, and drops the header", () => {
    const req = requestOf("/store/products", "en", "en")
    run(req)
    expect(req.locale).toBeUndefined()
    expect(req.headers[LOCALE_HEADER]).toBeUndefined()
  })

  it("keeps the locale the query gave, the header dropped all the same", () => {
    const req = requestOf("/store/products?locale=en", "en", "de")
    run(req)
    expect(req.locale).toBe("en")
    expect(req.headers[LOCALE_HEADER]).toBeUndefined()
  })

  it("leaves a request with neither as it was", () => {
    const req = requestOf("/store/products?limit=2", undefined)
    run(req)
    expect(req.locale).toBeUndefined()
  })
})
