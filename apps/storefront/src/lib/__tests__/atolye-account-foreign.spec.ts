import { describe, expect, it } from "vitest"
import { atolyeTheme } from "@qticaret/theme-atolye"
import type { AccountActions, AccountPageView, ForeignAddressStepView } from "@qticaret/ui"
import { renderPage } from "@/test/theme-render"

/**
 * docs/24 §3 D1: the address book abroad draws the foreign form (no
 * Turkish lists, no e-mail) and an edit form for each saved foreign
 * address; without the view's `foreignAddress` the Turkish book draws as
 * before.
 */

const done = () => Promise.resolve()
const saved = () => Promise.resolve({ ok: true, error: null })
const actions: AccountActions = {
  removeAddress: done,
  addAddress: saved,
  saveForeignAddress: saved,
  districts: () => Promise.resolve([]),
  neighborhoods: () => Promise.resolve([]),
  requestPrivacy: done,
  saveBilling: saved,
  removeFavorite: done,
  saveProfile: saved,
  saveConsents: saved,
  logout: done,
}

const foreignAddress: ForeignAddressStepView = {
  values: {
    email: "anna@example.com",
    phone: "",
    first_name: "Anna",
    last_name: "Schmidt",
    country: "",
    address_1: "",
    address_2: "",
    city: "",
    province: "",
    postal_code: "",
  },
  countries: [
    { value: "de", label: "Germany" },
    { value: "gb", label: "United Kingdom" },
  ],
  turkeyPath: "/hesap/adresler",
}

const ID = "cuaddr_01ABCDEFGHJK"

const account = (over: Partial<AccountPageView> = {}): AccountPageView => ({
  section: "addresses",
  name: "Anna",
  email: "anna@example.com",
  nav: [],
  notice: null,
  orders: [],
  pagination: null,
  addresses: [],
  newAddress: {
    values: {
      email: "anna@example.com",
      phone: "",
      first_name: "Anna",
      last_name: "Schmidt",
      province: "",
      district: "",
      neighborhood: "",
      address_1: "",
    },
    provinces: [{ value: "20", label: "Denizli" }],
    districts: [],
    neighborhoods: [],
  },
  favorites: [],
  privacyRequests: [],
  billing: null,
  profile: {
    first_name: "Anna",
    last_name: "Schmidt",
    phone: "",
    marketingEmail: false,
    marketingSms: false,
    marketingVersion: "v1",
  },
  ...over,
})

const draw = (over: Partial<AccountPageView> = {}, drawn: AccountActions = actions) =>
  renderPage(atolyeTheme, "AccountPage", { view: account(over), actions: drawn })

describe("the address book abroad", () => {
  it("adds a foreign address: the region's countries, no Turkish lists, no e-mail", () => {
    const html = draw({ foreignAddress })
    expect(html).toMatch(/<select id="country"[^>]*autoComplete="country"/)
    expect(html).toContain('<option value="gb">United Kingdom</option>')
    expect(html).not.toContain('value="tr"')
    for (const name of ["address_1", "city", "postal_code", "phone"]) {
      expect(html).toContain(`name="${name}"`)
    }
    expect(html).not.toContain('name="district"')
    expect(html).not.toContain('name="email"')
    expect(html).toContain('href="/hesap/adresler" hrefLang="tr"')
    expect(html).toContain("Adresi kaydet")
  })

  it("changes a saved foreign address in its own form, its fields' ids its own", () => {
    const html = draw({
      foreignAddress,
      addresses: [
        {
          id: ID,
          name: "Anna Schmidt",
          lines: ["Invalidenstraße 1", "Berlin 10115", "Germany"],
          foreign: { ...foreignAddress.values, country: "de", city: "Berlin" },
        },
        { id: "cuaddr_02ABCDEFGHJK", name: "Elif Yıldız", lines: ["Kınıklı Cad. No: 12"] },
      ],
    })
    expect(html).toContain(`<input type="hidden" name="id" value="${ID}"/>`)
    expect(html).toContain(`id="${ID}-city"`)
    expect(html).toContain(`for="${ID}-country"`)
    expect(html).toContain('value="Berlin"')
    expect(html).toContain('<option value="de" selected="">Germany</option>')
    // One edit form: the Turkish card has none
    expect(html.match(/data-edit=""/g)).toHaveLength(1)
  })

  it("keeps the Turkish book without the view's foreign form, or without its action", () => {
    const without: AccountActions = { ...actions }
    delete without.saveForeignAddress
    for (const html of [draw(), draw({ foreignAddress }, without)]) {
      expect(html).toContain('name="district"')
      expect(html).not.toContain('name="country"')
      expect(html).not.toContain("data-edit")
    }
  })
})
