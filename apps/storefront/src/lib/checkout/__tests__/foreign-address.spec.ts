import { describe, expect, it } from "vitest"
import { firstForeignProblem, intlPhone, postalCodeFits } from "@qticaret/ui/lib/foreign-address"
import { addressComplete } from "../cart"
import type { CheckoutCart } from "../cart"
import { countryOptions, foreignAddressFromForm, foreignAddressPayload } from "../foreign-address"

/**
 * docs/24 §3 D1: a foreign delivery address, checked by one set of rules
 * in the browser and the action; the country one of the shop's abroad,
 * never Turkey, the phone with its country code, a simple postal length.
 */

const COUNTRIES = ["de", "gb", "us", "ae"]

const filled = {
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
}

const formOf = (values: Record<string, string>) => {
  const form = new FormData()
  Object.entries(values).forEach(([key, value]) => {
    form.set(key, value)
  })
  return form
}

describe("the foreign address rules", () => {
  it("takes a full German address, the second line and state left out", () => {
    expect(firstForeignProblem(filled, COUNTRIES)).toBeNull()
  })

  it("asks for a phone with its country code, 00 read as +", () => {
    expect(intlPhone("+44 20 7946 0958")).toBe("+442079460958")
    expect(intlPhone("0049 (30) 123-4567")).toBe("+49301234567")
    expect(intlPhone("0532 000 00 00")).toBeNull()
    expect(intlPhone("+0 123")).toBeNull()
    expect(firstForeignProblem({ ...filled, phone: "030 1234567" }, COUNTRIES)).toEqual({
      field: "phone",
      error: "checkout.phone_intl_invalid",
    })
  })

  it("refuses a country the shop does not ship to, and Turkey always", () => {
    expect(firstForeignProblem({ ...filled, country: "fr" }, COUNTRIES)).toEqual({
      field: "country",
      error: "checkout.country_required",
    })
    expect(firstForeignProblem({ ...filled, country: "tr" }, [...COUNTRIES, "tr"])).toEqual({
      field: "country",
      error: "checkout.country_required",
    })
    expect(firstForeignProblem({ ...filled, country: "" }, COUNTRIES)?.field).toBe("country")
  })

  it("checks a postal code's length by country only, empty where the country has none", () => {
    expect(postalCodeFits("de", "10115")).toBe(true)
    expect(postalCodeFits("de", "1011")).toBe(false)
    expect(postalCodeFits("gb", "SW1A 1AA")).toBe(true)
    expect(postalCodeFits("us", "94103-1234")).toBe(true)
    expect(postalCodeFits("us", "9410")).toBe(false)
    expect(postalCodeFits("br", "01310-100")).toBe(true)
    expect(postalCodeFits("de", "")).toBe(false)
    expect(postalCodeFits("ae", "")).toBe(true)
    expect(postalCodeFits("de", "<b>1</b>")).toBe(false)
    expect(firstForeignProblem({ ...filled, postal_code: "" }, COUNTRIES)).toEqual({
      field: "postal_code",
      error: "checkout.postal_code_invalid",
    })
  })

  it("names the first field wrong in the form's order", () => {
    expect(
      firstForeignProblem({ ...filled, first_name: " ", city: "", address_1: "x" }, COUNTRIES)
    ).toEqual({ field: "first_name", error: "checkout.name_required" })
    expect(firstForeignProblem({ ...filled, city: "" }, COUNTRIES)).toEqual({
      field: "city",
      error: "checkout.city_required",
    })
  })

  it("does not judge a field the form does not send (the account's e-mail)", () => {
    const rest: Partial<typeof filled> = { ...filled }
    delete rest.email
    expect(firstForeignProblem(rest, COUNTRIES)).toBeNull()
  })

  it("refuses a control or format character inside a field", () => {
    expect(firstForeignProblem({ ...filled, address_1: "Hauptstr.\n5" }, COUNTRIES)).toEqual({
      field: "address_1",
      error: "checkout.street_required",
    })
    expect(firstForeignProblem({ ...filled, city: "Ber\u0000lin" }, COUNTRIES)).toEqual({
      field: "city",
      error: "checkout.city_required",
    })
    expect(firstForeignProblem({ ...filled, first_name: "An​na" }, COUNTRIES)).toEqual({
      field: "first_name",
      error: "checkout.name_required",
    })
    expect(firstForeignProblem({ ...filled, address_2: "Hof‮" }, COUNTRIES)).toEqual({
      field: "address_2",
      error: "checkout.address_invalid",
    })
  })
})

describe("the foreign address as the cart takes it", () => {
  it("reads the form, the phone in E.164, the country and postal code normalised", () => {
    const parsed = foreignAddressFromForm(
      formOf({ ...filled, country: "GB", postal_code: "sw1a 1aa", phone: "0044 20 7946 0958" }),
      COUNTRIES
    )
    expect(parsed).toMatchObject({
      ok: true,
      value: { country_code: "gb", postal_code: "SW1A 1AA", phone: "+442079460958" },
    })
  })

  it("answers a refusal with its message key", () => {
    expect(foreignAddressFromForm(formOf({ ...filled, city: "" }), COUNTRIES)).toEqual({
      ok: false,
      error: "checkout.city_required",
    })
  })

  it("sends one address for delivery and invoice, an empty line as null", () => {
    const parsed = foreignAddressFromForm(formOf(filled), COUNTRIES)
    if (!parsed.ok) {
      throw new Error(parsed.error)
    }
    const payload = foreignAddressPayload(parsed.value)
    expect(payload.email).toBe("anna@example.com")
    expect(payload.shipping_address).toEqual({
      first_name: "Anna",
      last_name: "Schmidt",
      phone: "+49301234567",
      address_1: "Invalidenstraße 1",
      address_2: null,
      city: "Berlin",
      province: null,
      postal_code: "10115",
      country_code: "de",
    })
    expect(payload.billing_address).toEqual(payload.shipping_address)
  })
})

describe("the country select", () => {
  it("lists the region's countries by English name in order, never Turkey", () => {
    expect(countryOptions(["us", "DE", "tr", "gb", "de", "x"], "en")).toEqual([
      { value: "de", label: "Germany" },
      { value: "gb", label: "United Kingdom" },
      { value: "us", label: "United States" },
    ])
  })

  it("names them in the page's language", () => {
    expect(countryOptions(["de"], "tr")).toEqual([{ value: "de", label: "Almanya" }])
  })
})

describe("a foreign address completes the address step", () => {
  const cart = (address: Partial<NonNullable<CheckoutCart["shipping_address"]>>) =>
    ({
      email: "anna@example.com",
      shipping_address: {
        first_name: "Anna",
        last_name: "Schmidt",
        phone: "+49301234567",
        address_1: "Invalidenstraße 1",
        address_2: null,
        city: "Berlin",
        province: null,
        postal_code: "10115",
        country_code: "de",
        ...address,
      },
    }) as CheckoutCart

  it("without a neighbourhood or province abroad, never so in Turkey", () => {
    expect(addressComplete(cart({}))).toBe(true)
    expect(addressComplete(cart({ city: null }))).toBe(false)
    expect(addressComplete(cart({ country_code: "tr" }))).toBe(false)
    expect(addressComplete(cart({ country_code: null }))).toBe(false)
    expect(
      addressComplete(cart({ country_code: "tr", address_2: "Moda", province: "İstanbul" }))
    ).toBe(true)
  })
})
