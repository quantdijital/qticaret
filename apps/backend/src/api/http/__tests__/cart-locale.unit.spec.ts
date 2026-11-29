import type { MedusaRequest } from "@medusajs/framework/http"
import { nextCartLocale } from "../../../workflows/checkout/cart-locale"
import { checkoutLocaleOf } from "../cart-locale"

const requestIn = (locale?: unknown) => ({ locale }) as unknown as MedusaRequest

/** docs/24 E2: the checkout's language, from the storefront's `?locale=` only. */
describe("checkoutLocaleOf", () => {
  it("is Turkish without a language", () => {
    expect(checkoutLocaleOf(requestIn())).toBe("tr")
    expect(checkoutLocaleOf(requestIn(""))).toBe("tr")
  })

  it("is a language the storefront serves, exactly", () => {
    expect(checkoutLocaleOf(requestIn("en"))).toBe("en")
  })

  it("is none for one it does not serve: nothing is recorded", () => {
    expect(checkoutLocaleOf(requestIn("de"))).toBeNull()
    expect(checkoutLocaleOf(requestIn("en-US"))).toBeNull()
    expect(checkoutLocaleOf(requestIn(["en"]))).toBeNull()
  })
})

describe("nextCartLocale", () => {
  it("writes nothing on a Turkish cart that never had another language", () => {
    expect(nextCartLocale(null, "tr")).toBeUndefined()
    expect(nextCartLocale({ qt_order_note: "x" }, "tr")).toBeUndefined()
  })

  it("records an English checkout, once", () => {
    expect(nextCartLocale(null, "en")).toBe("en")
    expect(nextCartLocale({ qt_locale: "en" }, "en")).toBeUndefined()
  })

  it("turns back to Turkish when the shopper finishes in Turkish", () => {
    expect(nextCartLocale({ qt_locale: "en" }, "tr")).toBe("tr")
  })
})
