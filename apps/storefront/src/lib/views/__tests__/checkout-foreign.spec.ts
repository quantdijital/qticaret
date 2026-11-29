import { beforeEach, describe, expect, it, vi } from "vitest"
import type { CheckoutPageView } from "@qticaret/ui"
import type { CheckoutCart } from "@/lib/checkout/cart"

const countries = vi.hoisted(() => ({ list: ["us", "de", "gb"] as string[] }))
vi.mock("@/lib/store-api/market", () => ({
  regionCountries: () => Promise.resolve(countries.list),
}))

const { withForeignAddress, foreignValuesOf } = await import("../checkout-foreign")

/**
 * docs/24 §3 D1: the foreign address form only on a page abroad while the
 * shop sells there, never for a payment link's cart; the Turkish view
 * untouched everywhere else.
 */

const t = Object.assign((key: string) => key, { locale: "en" }) as never

const view = {
  address: {
    values: {
      email: "",
      phone: "",
      first_name: "",
      last_name: "",
      province: "",
      district: "",
      neighborhood: "",
      address_1: "",
    },
    provinces: [],
    districts: [],
    neighborhoods: [],
  },
  addressSummary: { email: "anna@example.com", name: "Anna Schmidt", lines: ["x"], phone: "" },
  invoice: { text: "Bireysel fatura", link: null },
} as unknown as CheckoutPageView

const german = {
  first_name: "Anna",
  last_name: "Schmidt",
  phone: "+49301234567",
  address_1: "Invalidenstraße 1",
  address_2: null,
  city: "Berlin",
  province: null,
  postal_code: "10115",
  country_code: "de",
}

const cart = (over: Partial<CheckoutCart> = {}) =>
  ({ id: "cart_1", email: "anna@example.com", shipping_address: german, ...over }) as CheckoutCart

const ABROAD = { regionId: "reg_int", currency: "eur", international: true }

beforeEach(() => {
  countries.list = ["us", "de", "gb"]
})

describe("the checkout's foreign address form", () => {
  it("is offered abroad with the region's countries and the Turkish store's checkout", async () => {
    const shown = await withForeignAddress(view, cart(), ABROAD, t, null)

    expect(shown.address.foreign).toMatchObject({
      values: { country: "de", city: "Berlin", postal_code: "10115" },
      countries: [
        { value: "de", label: "Germany" },
        { value: "gb", label: "United Kingdom" },
        { value: "us", label: "United States" },
      ],
      turkeyPath: "/odeme",
    })
    // No Turkish invoice profile (its ID numbers) for a foreign buyer
    expect(shown.invoice).toBeNull()
    expect(shown.addressSummary?.lines).toEqual(["Invalidenstraße 1", "Berlin 10115", "Germany"])
  })

  it("leaves the Turkish view as it was on a lira page, a payment link's cart, or no country", async () => {
    const lira = { regionId: "reg_try", currency: "try", international: false }
    expect(await withForeignAddress(view, cart(), lira, t, null)).toBe(view)
    const link = cart({ metadata: { qt_payment_link: "plink_1" } })
    expect(await withForeignAddress(view, link, ABROAD, t, null)).toBe(view)
    countries.list = []
    expect(await withForeignAddress(view, cart(), ABROAD, t, null)).toBe(view)
  })

  it("starts empty over a Turkish address, from the account's foreign one when it has it", () => {
    const turkish = { ...german, country_code: "tr", city: "Kadıköy" }
    expect(foreignValuesOf(cart({ shipping_address: turkish }), null)).toMatchObject({
      country: "",
      city: "",
      email: "anna@example.com",
    })
    const customer = {
      email: "anna@example.com",
      first_name: "Anna",
      last_name: "Schmidt",
      phone: null,
      address: { ...german, country_code: "GB", city: "London" },
    }
    expect(foreignValuesOf(cart({ shipping_address: turkish }), customer)).toMatchObject({
      country: "gb",
      city: "London",
    })
  })
})
