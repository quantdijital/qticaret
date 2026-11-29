import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { addressTextIssue, refuseAddressText } from "../address-text"

const ADDRESS = {
  first_name: "Elif",
  last_name: "Yıldız",
  phone: "+905321234567",
  address_1: "Kınıklı Mah. Hüseyin Yılmaz Cad. No: 12",
  address_2: null,
  city: "Pamukkale",
  province: "Denizli",
  postal_code: "20160",
  country_code: "tr",
}

const run = (body: unknown) => {
  const json = jest.fn()
  const res = {
    status: jest.fn(() => ({ json })),
    setHeader: jest.fn(),
    removeHeader: jest.fn(),
    getHeader: jest.fn(),
    locals: {},
  } as unknown as MedusaResponse
  const req = {
    validatedBody: body,
    headers: {},
    method: "POST",
    path: "/store/customers/me/addresses",
    originalUrl: "/store/customers/me/addresses",
    url: "/store/customers/me/addresses",
    get: jest.fn(),
  } as unknown as MedusaRequest
  const next = jest.fn() as unknown as MedusaNextFunction & jest.Mock
  refuseAddressText(req, res, next)
  return { next, json, status: (res as unknown as { status: jest.Mock }).status }
}

/** Security review of PR #569: an address written straight to the Store API reads as the forms'. */
describe("a customer's address lines through the Store API", () => {
  it("takes a Turkish address and a foreign one as they are", () => {
    expect(addressTextIssue(ADDRESS)).toBeNull()
    expect(
      addressTextIssue({ ...ADDRESS, country_code: "de", city: "Berlin", postal_code: "10115" })
    ).toBeNull()
    expect(run(ADDRESS).next).toHaveBeenCalledWith()
  })

  it("refuses control and format characters in any line", () => {
    for (const [field, value] of [
      ["address_1", "Cad.\u0000 12"],
      ["city", "Pamuk\nkale"],
      ["first_name", "El​if"],
      ["province", "‮Denizli"],
      ["company", "Firma\u0007"],
    ] as const) {
      expect(addressTextIssue({ ...ADDRESS, [field]: value })).toEqual({
        field,
        code: "tr_address.control_character",
      })
    }
  })

  it("caps each line at the checkout's length", () => {
    expect(addressTextIssue({ ...ADDRESS, city: "x".repeat(61) })).toEqual({
      field: "city",
      code: "tr_address.field_too_long",
    })
    expect(addressTextIssue({ ...ADDRESS, postal_code: "12345678901" })).toEqual({
      field: "postal_code",
      code: "tr_address.field_too_long",
    })
    expect(addressTextIssue({ ...ADDRESS, address_1: "x".repeat(200) })).toBeNull()
  })

  it("answers a refusal with 400 and the field named, and leaves other bodies alone", () => {
    const refused = run({ ...ADDRESS, address_2: "Kat 2\r\n" })
    expect(refused.next).not.toHaveBeenCalled()
    expect(refused.status).toHaveBeenCalledWith(400)
    expect(refused.json).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "invalid_data",
        message: "tr_address.control_character",
        issues: [{ field: "address_2", code: "tr_address.control_character" }],
      })
    )
    expect(run(undefined).next).toHaveBeenCalledWith()
  })
})
