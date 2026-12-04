import { anyEmailOf, cleanField, customerDataOf, phoneOf, usableEmail } from "../customer-record"
import type { SourceCustomer } from "../types"

/** A moved customer as written, whatever the source: no control or bidi characters (security review M1). */

const customer = (over: Partial<SourceCustomer> = {}): SourceCustomer => ({
  source_key: "7",
  email: "ayse@example.com",
  first_name: "Ayşe",
  last_name: "Yılmaz",
  phone: "0532 111 22 33",
  addresses: [],
  marketing: null,
  created_at: null,
  ...over,
})

describe("a moved customer's record", () => {
  it("strips NUL and bidi overrides from names, company, address lines and phone", () => {
    const data = customerDataOf(
      customer({
        first_name: "Ay\u0000şe",
        last_name: "\u202EzamlıY",
        phone: "0532\u0000 111 22 33",
        addresses: [
          {
            first_name: "Ay\u202Eşe",
            last_name: "Yılmaz\u0000",
            company: "Atölye\u2066 Ltd\u2069",
            address_1: "Cumhuriyet Cad.\u0000 No: 4",
            address_2: "\u202E",
            city: "Kadıköy\u200F",
            province: "İstanbul\u0007",
            postal_code: "34710\u0000",
            phone: "\u202D0532 111 22 33",
          },
        ],
      })
    )
    expect(data).toMatchObject({
      email: "ayse@example.com",
      first_name: "Ayşe",
      last_name: "zamlıY",
      phone: "+905321112233",
    })
    expect(data.addresses[0]).toEqual({
      first_name: "Ayşe",
      last_name: "Yılmaz",
      company: "Atölye Ltd",
      address_1: "Cumhuriyet Cad. No: 4",
      // Nothing left once cleaned: no line at all
      address_2: null,
      city: "Kadıköy",
      province: "İstanbul",
      postal_code: "34710",
      phone: "+905321112233",
      country_code: "tr",
    })
    expect(JSON.stringify(data)).not.toMatch(/[\p{Cc}\p{Cf}]|\\u0000/u)
  })

  it("refuses an e-mail with a control or format character instead of repairing it", () => {
    expect(usableEmail("ayse@example.com")).toBe(true)
    expect(usableEmail(" Ayse@Example.com ")).toBe(true)
    expect(usableEmail("ay\u0000se@example.com")).toBe(false)
    expect(usableEmail("ayse@exam\u202Eple.com")).toBe(false)
    expect(usableEmail("ayse\u200B@example.com")).toBe(false)
    expect(usableEmail("ayse@example")).toBe(false)
  })

  it("matches an address whatever its stored case, ILIKE's own characters taken literally", () => {
    expect(anyEmailOf(["Elif@Example.com", " elif@example.com", "a_b%c@x.com"])).toEqual({
      $or: [{ email: { $ilike: "elif@example.com" } }, { email: { $ilike: "a\\_b\\%c@x.com" } }],
    })
  })

  it("keeps a number it cannot read as Turkish as given, cleaned", () => {
    expect(phoneOf("+49 30 1234\u0000567")).toBe("+49 30 1234567")
    expect(phoneOf("\u202E")).toBeNull()
    expect(cleanField("  ")).toBeNull()
  })
})
