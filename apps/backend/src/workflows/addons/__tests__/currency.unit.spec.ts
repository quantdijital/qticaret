import { AddonsInput, addonCurrencyProblem, toStoredAddons } from "../../../lib/catalog/addons"
import type { StoredAddon } from "../../../lib/catalog/addons"
import { assertAddonsInLira } from "../checkout"
import type { AddonCart } from "../cart"
import { priceAddonLine } from "../price-line"

let next = 0
const ids = (prefix: "ad" | "ch") => `${prefix}_${String((next += 1))}`

const stored = (): StoredAddon[] =>
  toStoredAddons(AddonsInput.parse([{ kind: "text", label: "Yazı", price: 200 }]), ids)

const line = {
  id: "cali_1",
  variant_id: "variant_1",
  product_id: "prod_1",
  quantity: 1,
  unit_price: 50,
}

const cartIn = (currency: string, metadata: Record<string, unknown> | null = null): AddonCart => ({
  id: "cart_1",
  currency_code: currency,
  items: [{ ...line, metadata }],
})

const withAddons = {
  qt_addons: {
    items: [{ addon_id: "ad_1", kind: "text", label: "Yazı", value: "A", amount: 200 }],
  },
}

// Pricing a foreign cart must stop before any price is read
const container = {
  resolve: () => {
    throw new Error("no price is read for a foreign cart")
  },
}

/** Add-on amounts are lira: never charged as another currency (security review of PR #542, M1). */
describe("add-ons in a non-lira cart", () => {
  it("names the problem for any currency but lira", () => {
    expect(addonCurrencyProblem("try")).toBeNull()
    expect(addonCurrencyProblem("TRY")).toBeNull()
    expect(addonCurrencyProblem("usd")).toEqual({
      key: "international.addons_lira_only",
      field: "items",
    })
  })

  it("refuses picks on a foreign cart without pricing them", async () => {
    const addons = stored()
    const result = await priceAddonLine(container, cartIn("usd"), line, addons, [
      { addon_id: addons[0]?.id ?? "", value: "Ada" },
    ])
    expect(result).toEqual({
      problem: { key: "international.addons_lira_only", field: "items" },
    })
  })

  it("still takes add-ons off a foreign cart's line", async () => {
    expect(await priceAddonLine(container, cartIn("usd"), line, stored(), [])).toEqual({
      priced: null,
    })
  })

  it("stops a foreign cart's repricing when a line carries add-ons", () => {
    const thrown = (cart: AddonCart): unknown => {
      try {
        assertAddonsInLira(cart)
        return null
      } catch (error) {
        return error
      }
    }
    expect(thrown(cartIn("usd", withAddons))).toMatchObject({
      safeMessage: "international.addons_lira_only",
      field: "items",
    })
    expect(thrown(cartIn("usd"))).toBeNull()
    expect(thrown(cartIn("try", withAddons))).toBeNull()
  })
})
