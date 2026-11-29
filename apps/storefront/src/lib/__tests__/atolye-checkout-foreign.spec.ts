import { describe, expect, it } from "vitest"
import { atolyeTheme } from "@qticaret/theme-atolye"
import type {
  CheckoutActions,
  CheckoutPageView,
  CheckoutSummaryView,
  ForeignAddressStepView,
} from "@qticaret/ui"
import { renderPage } from "@/test/theme-render"

/**
 * docs/24 §3 D1: the checkout draws the foreign address form only when the
 * view carries it (a page abroad while the shop sells there); the Turkish
 * form, its invoice row and everything else draw as before without it.
 */

const save = () => Promise.resolve({ ok: true, error: null })

const actions: CheckoutActions = {
  saveAddress: save,
  saveForeignAddress: save,
  chooseShipping: save,
  placeOrder: () => Promise.resolve({ ok: true, error: null, challenge: null }),
  districts: () => Promise.resolve([]),
  neighborhoods: () => Promise.resolve([]),
}

const summary: CheckoutSummaryView = {
  lines: [{ id: "cali_1", title: "Mug", detail: null, quantity: 1, total: "€20.00", image: null }],
  items: "€20.00",
  discount: null,
  shipping: null,
  total: "€20.00",
}

const foreign: ForeignAddressStepView = {
  values: {
    email: "anna@example.com",
    phone: "+49 30 1234567",
    first_name: "Anna",
    last_name: "Schmidt",
    country: "de",
    address_1: "Invalidenstraße 1",
    address_2: "",
    city: "Berlin",
    province: "",
    postal_code: "10115",
  },
  countries: [
    { value: "de", label: "Germany" },
    { value: "gb", label: "United Kingdom" },
  ],
  turkeyPath: "/odeme",
}

const view = (over: Partial<CheckoutPageView> = {}): CheckoutPageView => ({
  step: "address",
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
    provinces: [{ value: "20", label: "Denizli" }],
    districts: [],
    neighborhoods: [],
  },
  addressSummary: null,
  shippingOptions: [],
  shippingSelected: null,
  shippingSummary: null,
  paymentMethods: [],
  contracts: {},
  ageLimit: null,
  marketingVersion: "checkout-1",
  summary,
  error: null,
  editPaths: { address: "/en/checkout?adim=adres", shipping: "/x", payment: "/en/checkout" },
  invoice: { text: "Faturanız bireysel olarak kesilir.", link: null },
  ...over,
})

const draw = (over: Partial<CheckoutPageView> = {}, drawn: CheckoutActions = actions) =>
  renderPage(atolyeTheme, "CheckoutPage", { view: view(over), actions: drawn })

const abroad = (over: Partial<CheckoutPageView> = {}) =>
  draw({ address: { ...view().address, foreign }, ...over })

describe("the theme's foreign address form", () => {
  it("asks for the country among the shop's, the lines, city, state and postal code", () => {
    const html = abroad()

    expect(html).toMatch(/<select id="country"[^>]*autoComplete="country"/)
    expect(html).toContain('<option value="de" selected="">Germany</option>')
    expect(html).toContain('<option value="gb">United Kingdom</option>')
    for (const name of ["address_1", "address_2", "city", "province", "postal_code", "phone"]) {
      expect(html).toContain(`name="${name}"`)
    }
    expect(html).toContain('autoComplete="postal-code"')
    expect(html).toContain('value="10115"')
    // No Turkish lists
    expect(html).not.toContain('name="district"')
    expect(html).not.toContain('name="neighborhood"')
  })

  it("labels every field for a reader", () => {
    const html = abroad()
    for (const id of ["country", "address_1", "address_2", "city", "province", "postal_code"]) {
      expect(html).toContain(`for="${id}"`)
    }
    expect(html).toContain("Ülke")
    expect(html).toContain("Posta kodu")
  })

  it("sends a delivery in Turkey to the Turkish store's checkout", () => {
    const html = abroad()
    expect(html).toContain('href="/odeme" hrefLang="tr"')
    expect(html).toContain("Türkçe mağazaya geçin")
  })

  it("offers the account's saved foreign addresses to pick, none without them", () => {
    const html = draw({
      address: {
        ...view().address,
        foreign: {
          ...foreign,
          saved: [
            {
              id: "cuaddr_01ABCDEFGHJK",
              name: "Anna Schmidt",
              lines: ["Baker Street 221", "London NW1 6XE", "United Kingdom"],
              values: { ...foreign.values, country: "gb", postal_code: "NW1 6XE" },
            },
          ],
        },
      },
    })
    expect(html).toContain("Kayıtlı adresleriniz")
    expect(html).toMatch(/<button type="button" aria-pressed="false"[^>]*>.*Anna Schmidt/)
    expect(html).toContain("Baker Street 221")
    expect(abroad()).not.toContain("Kayıtlı adresleriniz")
  })

  it("draws no invoice row when the view has none (a foreign address)", () => {
    const html = abroad({ step: "payment", invoice: null })
    expect(html).not.toContain("Faturanız bireysel olarak kesilir.")
  })
})

describe("the Turkish checkout without a foreign form", () => {
  it("draws the province select and the invoice row as before", () => {
    const html = draw({ step: "payment" })
    expect(html).toContain("Faturanız bireysel olarak kesilir.")
    const address = draw()
    expect(address).toContain('name="province"')
    expect(address).toContain('name="district"')
    expect(address).not.toContain('name="country"')
  })

  it("keeps the Turkish form when the theme is not given the foreign action", () => {
    const without: CheckoutActions = { ...actions }
    delete without.saveForeignAddress
    const html = draw({ address: { ...view().address, foreign } }, without)
    expect(html).toContain('name="district"')
    expect(html).not.toContain('name="country"')
  })
})
