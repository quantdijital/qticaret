import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { isValidationError } from "../../../lib/errors"
import {
  LOCALE_HEADER,
  hasLocaleQuery,
  localeFromQueryOnly,
  storefrontLocale,
} from "../store-locale"
import type { QueryParser } from "../store-locale"

// Like Express's default parser (qs): at most 1000 parameters, the first value of a repeated one
const PARAMETER_LIMIT = 1000
const capped: QueryParser = (query) => {
  const parsed: Record<string, unknown> = {}
  for (const [key, value] of [...new URLSearchParams(query)].slice(0, PARAMETER_LIMIT)) {
    parsed[key] ??= value
  }
  return parsed
}

// As Medusa's applyLocale leaves it: `req.locale` set, from the query or the header
const requestOf = (
  url: string,
  locale: string | undefined,
  header?: string,
  parse: QueryParser | undefined = capped
) =>
  ({
    originalUrl: url,
    url,
    app: { get: (name: string) => (name === "query parser fn" ? parse : undefined) },
    headers: header === undefined ? {} : { [LOCALE_HEADER]: header },
    locale,
  }) as unknown as MedusaRequest & { locale?: string }

const run = (req: MedusaRequest) => {
  const next = jest.fn()
  localeFromQueryOnly(req, {} as MedusaResponse, next)
  expect(next).toHaveBeenCalledTimes(1)
}

// 1000 parameters first: the app's parser never reaches the `locale` after them
const padded = `/store/products?${Array.from(
  { length: PARAMETER_LIMIT },
  (_, index) => `p${String(index)}=1`
).join("&")}&locale=en`

describe("hasLocaleQuery (docs/24 §5 row 6, K24)", () => {
  it.each([
    ["/store/products?locale=en", true],
    ["/store/products?limit=2&locale=en-US", true],
    ["/store/products", false],
    ["/store/products?locale=", false],
    ["/store/products?limit=2", false],
    ["/store/products?xlocale=en", false],
  ] as const)("%s → %s", (target, expected) => {
    expect(hasLocaleQuery(target, capped)).toBe(expected)
  })

  it("decides by the app's parser, its parameter cap included", () => {
    expect(hasLocaleQuery(padded, capped)).toBe(false)
  })

  it("finds none when the app parses no query", () => {
    expect(hasLocaleQuery("/store/products?locale=en", undefined)).toBe(false)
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

  it("takes back the header's locale when the query's lies past the parameter cap", () => {
    // Medusa saw no `locale` in the capped query and took `de` from the header
    const req = requestOf(padded, "de", "de")
    run(req)
    expect(req.locale).toBeUndefined()
  })

  it("leaves a request with neither as it was", () => {
    const req = requestOf("/store/products?limit=2", undefined)
    run(req)
    expect(req.locale).toBeUndefined()
  })
})

describe("storefrontLocale (docs/24 §3 B-4)", () => {
  it("is Turkish when the call names no language", () => {
    expect(storefrontLocale(requestOf("/store/seo/resolve?path=/x", undefined))).toBe("tr")
  })

  it("is the storefront language the query named", () => {
    expect(storefrontLocale(requestOf("/store/seo/resolve?path=/x&locale=en", "en"))).toBe("en")
  })

  it.each(["de", "en-US", "xx", "../x"])("refuses %s with a validation error (400)", (locale) => {
    let thrown: unknown
    try {
      storefrontLocale(requestOf(`/store/seo/resolve?path=/x&locale=${locale}`, locale))
    } catch (error) {
      thrown = error
    }
    expect(isValidationError(thrown)).toBe(true)
    expect(thrown).toMatchObject({ safeMessage: "seo.locale_invalid", field: "locale" })
  })

  it("ignores a header's language: the middleware has taken it back by then", () => {
    const req = requestOf("/store/seo/resolve?path=/x", "en", "en")
    run(req)
    expect(storefrontLocale(req)).toBe("tr")
  })
})
