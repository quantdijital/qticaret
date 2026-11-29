import { SECTIONS } from "../../../modules/platform-settings/sections"
import type { InternationalSettings } from "../../../modules/platform-settings/sections"
import { PAYTR_PAYMENT_PROVIDER_ID, IYZICO_PAYMENT_PROVIDER_ID } from "../../payments/checkout"
import { assertWithoutTurkey, planRegion, regionCountries } from "../region"

const ON: InternationalSettings = { ...SECTIONS.international.defaults, international_sales: true }

const COUNTRIES = [
  { iso_2: "tr", region_id: "reg_try" },
  { iso_2: "de", region_id: null },
  { iso_2: "us", region_id: null },
  { iso_2: "gb", region_id: "reg_uk" },
  { iso_2: "fr", region_id: "reg_intl" },
]

/** docs/24 §8.2 rule 1: Turkey is in the TRY region only. */
describe("international region", () => {
  it("takes every country but Turkey and those another region holds", () => {
    expect(regionCountries(null, COUNTRIES, "reg_intl")).toEqual({
      countries: ["de", "fr", "us"],
      skipped: ["gb"],
    })
    // Before it exists, a country already somewhere is skipped
    expect(regionCountries(null, COUNTRIES, null).countries).toEqual(["de", "us"])
  })

  it("never takes Turkey, even when the list names it", () => {
    expect(regionCountries(["TR", "de"], COUNTRIES, null).countries).toEqual(["de"])
    expect(() => {
      assertWithoutTurkey(["de", "tr"])
    }).toThrow("international.turkey_not_allowed")
    expect(() => {
      assertWithoutTurkey(["de", "TR"])
    }).toThrow("international.turkey_not_allowed")
  })

  it("skips a code that is no country", () => {
    expect(regionCountries(["de", "xx"], COUNTRIES, null)).toEqual({
      countries: ["de"],
      skipped: ["xx"],
    })
  })

  it("creates the region once on, with one currency, one card provider and inclusive prices", () => {
    const plan = planRegion(ON, null, COUNTRIES)
    expect(plan).toEqual({
      action: "create",
      skipped: ["gb", "fr"],
      data: {
        name: "International",
        currency_code: "usd",
        countries: ["de", "us"],
        automatic_taxes: true,
        is_tax_inclusive: true,
        payment_providers: [PAYTR_PAYMENT_PROVIDER_ID],
        metadata: { market: "international" },
      },
    })
  })

  it("updates an existing region with the settings' currency, countries and provider", () => {
    const plan = planRegion(
      { ...ON, currency: "eur", countries: ["de"], card_provider: "iyzico" },
      { id: "reg_intl" },
      COUNTRIES
    )
    expect(plan).toMatchObject({
      action: "update",
      id: "reg_intl",
      data: {
        currency_code: "eur",
        countries: ["de"],
        payment_providers: [IYZICO_PAYMENT_PROVIDER_ID],
      },
    })
  })

  it("off: makes nothing, and an existing region loses its countries", () => {
    const off = SECTIONS.international.defaults
    expect(planRegion(off, null, COUNTRIES)).toEqual({ action: "none" })
    expect(planRegion(off, { id: "reg_intl" }, COUNTRIES)).toMatchObject({
      action: "update",
      id: "reg_intl",
      data: { countries: [] },
    })
  })
})
