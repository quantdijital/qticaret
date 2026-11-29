import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TR_ADDRESS_MODULE } from "../../../modules/tr-address"
import { validateTrAddress } from "../../../modules/tr-address/validation"
import type TrAddressModuleService from "../../../modules/tr-address/service"
import { assertTrAddresses } from "../../tr-address/assert-tr-addresses"
import {
  assertCartTurkeyInLira,
  assertNewCartTurkeyInLira,
  assertUpdatedCartTurkeyInLira,
} from "../turkey-in-lira"

/**
 * docs/24 §3 D1: the storefront's foreign address form sends an address
 * with no Turkish district, neighbourhood or ID number. The address hooks
 * take it as it is (the Turkish reference data judges Turkish addresses
 * only) and still keep a Turkish address in lira (§8.2 rule 1).
 */

const GERMAN = {
  country_code: "de",
  province: null,
  city: "Berlin",
  address_2: null,
  postal_code: "10115",
  phone: "+4930123456",
}

const lookupAddress = jest.fn()
const service = { lookupAddress } as unknown as TrAddressModuleService

type Row = Record<string, unknown>

/** A container whose query answers each entity from the rows given. */
function container(rows: { cart?: Row; region?: Record<string, Row> } = {}): MedusaContainer {
  const graph = jest.fn(({ entity, filters }: { entity: string; filters: { id: string } }) =>
    Promise.resolve({
      data:
        entity === "cart"
          ? rows.cart
            ? [rows.cart]
            : []
          : rows.region?.[filters.id]
            ? [rows.region[filters.id]]
            : [],
    })
  )
  return {
    resolve: (key: string) => {
      if (key === ContainerRegistrationKeys.QUERY) {
        return { graph }
      }
      if (key === TR_ADDRESS_MODULE) {
        return service
      }
      throw new Error(`unexpected ${key}`)
    },
  } as unknown as MedusaContainer
}

const REGIONS = {
  reg_try: { id: "reg_try", currency_code: "try" },
  reg_eur: { id: "reg_eur", currency_code: "eur" },
}

const refusal = { safeMessage: "international.turkey_address_in_lira" }

beforeEach(() => {
  lookupAddress.mockReset()
})

describe("a foreign address through the Turkish address checks", () => {
  it("is not looked up in the Turkish reference data and has no issues", async () => {
    await expect(validateTrAddress(service, GERMAN)).resolves.toEqual([])
    await expect(validateTrAddress(service, { ...GERMAN, country_code: "US" })).resolves.toEqual([])
    expect(lookupAddress).not.toHaveBeenCalled()
  })

  it("passes the cart hooks' check as delivery and invoice address, no district asked", async () => {
    await expect(
      assertTrAddresses(container(), [
        ["shipping_address", GERMAN],
        ["billing_address", GERMAN],
      ])
    ).resolves.toBeUndefined()
    expect(lookupAddress).not.toHaveBeenCalled()
  })

  it("takes a foreign address over a stored Turkish one (merged fields are not Turkish)", async () => {
    const stored = { country_code: "tr", province: "İstanbul", city: "Kadıköy", address_2: "Moda" }
    await expect(
      assertTrAddresses(container(), [["shipping_address", { ...stored, ...GERMAN }]])
    ).resolves.toBeUndefined()
  })
})

describe("Turkey stays in lira with foreign addresses in the form", () => {
  it("lets a new foreign-currency cart ship abroad and refuses it to Turkey", async () => {
    const shop = container({ region: REGIONS })
    await expect(assertNewCartTurkeyInLira(shop, "reg_eur", "de")).resolves.toBeUndefined()
    await expect(assertNewCartTurkeyInLira(shop, "reg_eur", "TR")).rejects.toMatchObject(refusal)
    await expect(assertNewCartTurkeyInLira(shop, "reg_try", "tr")).resolves.toBeUndefined()
  })

  it("moves a lira cart with a Turkish address abroad only with its new foreign address", async () => {
    const shop = container({
      cart: {
        id: "cart_1",
        region_id: "reg_try",
        currency_code: "try",
        shipping_address: { country_code: "tr" },
      },
      region: REGIONS,
    })
    // The storefront's foreign form sends the region and the address in one update
    await expect(
      assertUpdatedCartTurkeyInLira(shop, "cart_1", "reg_eur", "de")
    ).resolves.toBeUndefined()
    // The region alone would leave the Turkish address in euros
    await expect(
      assertUpdatedCartTurkeyInLira(shop, "cart_1", "reg_eur", undefined)
    ).rejects.toMatchObject(refusal)
  })

  it("refuses a Turkish address on a cart already in a foreign currency", async () => {
    const shop = container({
      cart: {
        id: "cart_2",
        region_id: "reg_eur",
        currency_code: "eur",
        shipping_address: { country_code: "de" },
      },
      region: REGIONS,
    })
    await expect(assertUpdatedCartTurkeyInLira(shop, "cart_2", null, "tr")).rejects.toMatchObject(
      refusal
    )
    await expect(assertUpdatedCartTurkeyInLira(shop, "cart_2", null, "fr")).resolves.toBeUndefined()
  })
})

describe("a Turkish invoice address stays in lira too (PR #558 review)", () => {
  const billingRefusal = {
    ...refusal,
    field: "billing_address.country_code",
  }

  it("refuses a new foreign-currency cart billed to Turkey and takes it in lira", async () => {
    const shop = container({ region: REGIONS })
    await expect(assertNewCartTurkeyInLira(shop, "reg_eur", "de", "TR")).rejects.toMatchObject(
      billingRefusal
    )
    await expect(assertNewCartTurkeyInLira(shop, "reg_eur", "de", "de")).resolves.toBeUndefined()
    await expect(assertNewCartTurkeyInLira(shop, "reg_try", "tr", "tr")).resolves.toBeUndefined()
  })

  it("refuses a foreign-currency cart's invoice address changed to Turkey", async () => {
    const shop = container({
      cart: {
        id: "cart_3",
        region_id: "reg_eur",
        currency_code: "eur",
        shipping_address: { country_code: "de" },
        billing_address: { country_code: "de" },
      },
      region: REGIONS,
    })
    await expect(
      assertUpdatedCartTurkeyInLira(shop, "cart_3", null, undefined, "tr")
    ).rejects.toMatchObject(billingRefusal)
    await expect(
      assertUpdatedCartTurkeyInLira(shop, "cart_3", null, undefined, "at")
    ).resolves.toBeUndefined()
  })

  it("moves a lira cart billed to Turkey abroad only with its new foreign invoice address", async () => {
    const shop = container({
      cart: {
        id: "cart_4",
        region_id: "reg_try",
        currency_code: "try",
        shipping_address: { country_code: "tr" },
        billing_address: { country_code: "tr" },
      },
      region: REGIONS,
    })
    // The storefront's foreign form writes both addresses with the region
    await expect(
      assertUpdatedCartTurkeyInLira(shop, "cart_4", "reg_eur", "de", "de")
    ).resolves.toBeUndefined()
    // Only the delivery address moved: the stored Turkish invoice address stays
    await expect(
      assertUpdatedCartTurkeyInLira(shop, "cart_4", "reg_eur", "de", undefined)
    ).rejects.toMatchObject(billingRefusal)
    // An invoice address sent as null is cleared, not the stored Turkish one (PR #561 review)
    await expect(
      assertUpdatedCartTurkeyInLira(shop, "cart_4", "reg_eur", "de", null)
    ).resolves.toBeUndefined()
  })

  it("reads Turkey through spacing on a new or changed cart", async () => {
    const shop = container({
      cart: { id: "cart_6", region_id: "reg_eur", currency_code: "EUR" },
      region: REGIONS,
    })
    for (const code of [" tr", "TR ", "tr\n"]) {
      await expect(assertNewCartTurkeyInLira(shop, "reg_eur", "de", code)).rejects.toMatchObject(
        billingRefusal
      )
      await expect(
        assertUpdatedCartTurkeyInLira(shop, "cart_6", null, undefined, code)
      ).rejects.toMatchObject(billingRefusal)
    }
  })

  it("refuses at checkout a foreign-currency cart shipped abroad and billed to Turkey", async () => {
    const cart = (billing: string | null, currency = "usd") =>
      container({
        cart: {
          id: "cart_5",
          currency_code: currency,
          shipping_address: { country_code: "de" },
          billing_address: billing ? { country_code: billing } : null,
        },
      })
    await expect(assertCartTurkeyInLira(cart("Tr"), "cart_5")).rejects.toMatchObject(billingRefusal)
    await expect(assertCartTurkeyInLira(cart("de"), "cart_5")).resolves.toBeUndefined()
    await expect(assertCartTurkeyInLira(cart(null), "cart_5")).resolves.toBeUndefined()
    // Spacing does not hide Turkey (PR #561 review): providers trim it too
    for (const code of [" tr", "TR ", "tr\n"]) {
      await expect(assertCartTurkeyInLira(cart(code), "cart_5")).rejects.toMatchObject(
        billingRefusal
      )
    }
    await expect(assertCartTurkeyInLira(cart(""), "cart_5")).resolves.toBeUndefined()
    // The lira code in any case is lira
    await expect(assertCartTurkeyInLira(cart("tr", "TRY"), "cart_5")).resolves.toBeUndefined()
    // A lira cart may be billed anywhere, Turkey included
    await expect(assertCartTurkeyInLira(cart("tr", "try"), "cart_5")).resolves.toBeUndefined()
  })
})
