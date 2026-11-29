import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { liraCreditOnly } from "../lira-credit"

// Mounted with `app.use`, so the full path is only in `originalUrl`
function run(
  path: string,
  body: unknown,
  options: { method?: string; cartCurrency?: string | null } = {}
): Promise<{ passed: unknown; asked: unknown[] }> {
  const asked: unknown[] = []
  const query = {
    graph: (input: unknown) => {
      asked.push(input)
      return Promise.resolve({
        data:
          options.cartCurrency === null ? [] : [{ currency_code: options.cartCurrency ?? "try" }],
      })
    },
  }
  const req = {
    method: options.method ?? "POST",
    originalUrl: path,
    path: "/",
    body,
    scope: { resolve: () => query },
  } as unknown as MedusaRequest
  return new Promise((resolve) => {
    liraCreditOnly(req, {} as MedusaResponse, (error?: unknown) => {
      resolve({ passed: error, asked })
    })
  })
}

const keyOf = (passed: unknown) => (passed as { safeMessage?: string } | undefined)?.safeMessage

describe("liraCreditOnly (docs/24 D1-3)", () => {
  it.each(["/admin/gift-cards", "/admin/store-credit-accounts", "/ADMIN/gift-cards/"])(
    "makes %s in lira only",
    async (path) => {
      expect(keyOf((await run(path, { currency_code: "usd", value: 100 })).passed)).toBe(
        "gift_cards.lira_only"
      )
      expect((await run(path, { currency_code: "try", value: 100 })).passed).toBeUndefined()
      expect((await run(path, { currency_code: "TRY", value: 100 })).passed).toBeUndefined()
      // No currency, or not text: the plugin's own validation answers
      expect((await run(path, { value: 100 })).passed).toBeUndefined()
    }
  )

  it.each(["gift-cards", "store-credits"])(
    "refuses %s on a cart in another currency, takes them on a lira cart",
    async (route) => {
      const path = `/store/carts/cart_01ABC/${route}`
      const foreign = await run(path, { code: "X" }, { cartCurrency: "usd" })
      expect(keyOf(foreign.passed)).toBe("international.credit_not_allowed")
      expect(foreign.asked).toEqual([
        { entity: "cart", fields: ["currency_code"], filters: { id: "cart_01ABC" } },
      ])
      expect((await run(path, { code: "X" }, { cartCurrency: "try" })).passed).toBeUndefined()
      // An unknown cart is the plugin's 404
      expect((await run(path, { code: "X" }, { cartCurrency: null })).passed).toBeUndefined()
    }
  )

  it("leaves reads, removals and other routes alone", async () => {
    const foreign = { cartCurrency: "usd" }
    expect(
      (await run("/store/carts/cart_1/gift-cards", {}, { ...foreign, method: "DELETE" })).passed
    ).toBeUndefined()
    expect(
      (await run("/admin/gift-cards", { currency_code: "usd" }, { method: "GET" })).passed
    ).toBeUndefined()
    expect(
      (await run("/admin/gift-cards/gc_01", { currency_code: "usd" }, foreign)).passed
    ).toBeUndefined()
    expect((await run("/store/carts/cart_1/promotions", {}, foreign)).passed).toBeUndefined()
  })
})
