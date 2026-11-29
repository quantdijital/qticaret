import { describe, expect, it } from "vitest"
import { foreignBookAddressFromForm } from "../foreign-book"
import { savedForeignAddresses } from "@/lib/views/saved-foreign"
import type { CustomerAddress } from "../auth"

const COUNTRIES = ["de", "gb", "us"]

const formOf = (over: Record<string, string> = {}) => {
  const form = new FormData()
  const fields: Record<string, string> = {
    phone: "+49 30 1234567",
    first_name: "Anna",
    last_name: "Schmidt",
    country: "de",
    address_1: "Invalidenstraße 1",
    address_2: "",
    city: "Berlin",
    province: "",
    postal_code: "10115",
    ...over,
  }
  for (const [name, value] of Object.entries(fields)) {
    form.set(name, value)
  }
  return form
}

/** docs/24 §3 D1: a foreign address for the account's book, checked as the checkout checks it. */
describe("a foreign address for the book", () => {
  it("takes a foreign address without an e-mail, phone in E.164, empty lines as null", () => {
    expect(foreignBookAddressFromForm(formOf(), COUNTRIES)).toEqual({
      ok: true,
      id: null,
      address: {
        first_name: "Anna",
        last_name: "Schmidt",
        phone: "+49301234567",
        address_1: "Invalidenstraße 1",
        address_2: null,
        city: "Berlin",
        province: null,
        postal_code: "10115",
        country_code: "de",
      },
    })
  })

  it("never takes Turkey, nor a country outside the region", () => {
    for (const country of ["tr", "TR", "fr", ""]) {
      expect(foreignBookAddressFromForm(formOf({ country }), [...COUNTRIES, "tr"])).toEqual({
        ok: false,
        error: "checkout.country_required",
      })
    }
  })

  it("refuses control and format characters in any line", () => {
    for (const [field, value] of [
      ["address_1", "Invalidenstraße\u00001"],
      ["city", "Ber​lin"],
      ["first_name", "An\nna"],
      ["province", "‮evil"],
    ] as const) {
      const parsed = foreignBookAddressFromForm(formOf({ [field]: value }), COUNTRIES)
      expect(parsed.ok).toBe(false)
    }
  })

  it("refuses a phone without its country code and a postal code of the wrong length", () => {
    expect(foreignBookAddressFromForm(formOf({ phone: "030 1234567" }), COUNTRIES)).toEqual({
      ok: false,
      error: "checkout.phone_intl_invalid",
    })
    expect(foreignBookAddressFromForm(formOf({ postal_code: "123" }), COUNTRIES)).toEqual({
      ok: false,
      error: "checkout.postal_code_invalid",
    })
  })

  it("changes a saved address by its id, and refuses an id that is no address's", () => {
    const parsed = foreignBookAddressFromForm(formOf({ id: "cuaddr_01ABCDEFGHJK" }), COUNTRIES)
    expect(parsed.ok && parsed.id).toBe("cuaddr_01ABCDEFGHJK")
    for (const id of ["cus_01ABCDEFGHJK", "cuaddr_01/../x", "cuaddr_1"]) {
      expect(foreignBookAddressFromForm(formOf({ id }), COUNTRIES)).toEqual({
        ok: false,
        error: "checkout.address_invalid",
      })
    }
  })
})

const row = (over: Partial<CustomerAddress>): CustomerAddress => ({
  id: "cuaddr_01ABCDEFGHJK",
  first_name: "Anna",
  last_name: "Schmidt",
  phone: "+49301234567",
  address_1: "Invalidenstraße 1",
  address_2: null,
  city: "Berlin",
  province: null,
  postal_code: "10115",
  country_code: "de",
  ...over,
})

describe("the saved foreign addresses offered abroad", () => {
  it("offers the region's foreign ones with the country by name, never a Turkish one", () => {
    const saved = savedForeignAddresses(
      [
        row({}),
        row({ id: "cuaddr_02ABCDEFGHJK", country_code: "tr", city: "Denizli" }),
        row({ id: "cuaddr_03ABCDEFGHJK", country_code: "fr", city: "Paris" }),
      ],
      [...COUNTRIES, "tr"],
      "en"
    )
    expect(saved).toEqual([
      {
        id: "cuaddr_01ABCDEFGHJK",
        name: "Anna Schmidt",
        lines: ["Invalidenstraße 1", "Berlin 10115", "Germany", "+49301234567"],
        values: {
          email: "",
          phone: "+49301234567",
          first_name: "Anna",
          last_name: "Schmidt",
          country: "de",
          address_1: "Invalidenstraße 1",
          address_2: "",
          city: "Berlin",
          province: "",
          postal_code: "10115",
        },
      },
    ])
  })
})
