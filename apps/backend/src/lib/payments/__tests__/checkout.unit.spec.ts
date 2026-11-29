import { hostedCheckout, returnOrigins, returnUrlProblem } from "../checkout"

const origins = ["https://magaza.example.com", "http://localhost:8000"]

describe("returnUrlProblem (adr/0026: no open redirect)", () => {
  it("accepts addresses on the storefront's origins only", () => {
    expect(
      returnUrlProblem(
        { success: "https://magaza.example.com/odeme/tamam", failure: "http://localhost:8000/x" },
        origins
      )
    ).toBeNull()
    expect(
      returnUrlProblem(
        { success: "https://evil.example.com/", failure: "https://magaza.example.com/" },
        origins
      )
    ).toBe("return_urls.success")
    expect(
      returnUrlProblem(
        { success: "https://magaza.example.com/", failure: "https://magaza.example.com.evil.io/" },
        origins
      )
    ).toBe("return_urls.failure")
  })

  it("refuses user info and backslashes, which browsers read their own way", () => {
    for (const success of [
      "https://user@magaza.example.com/odeme",
      "https://magaza.example.com\\@evil.example.com/",
    ]) {
      expect(
        returnUrlProblem({ success, failure: "https://magaza.example.com/hata" }, origins)
      ).toBe("return_urls.success")
    }
  })
})

describe("returnOrigins", () => {
  const env = {
    STORE_CORS: "http://localhost:8000, https://magaza.example.com",
    ADMIN_CORS: "http://localhost:9000",
  }

  it("is the storefront's origins only, in development as where the shop runs (adr/0028)", () => {
    for (const NODE_ENV of ["production", "development", "test", undefined] as const) {
      const where = { ...env, NODE_ENV }
      expect(returnOrigins(where)).toEqual(["http://localhost:8000", "https://magaza.example.com"])
    }
  })
})

describe("hostedCheckout buyer address", () => {
  const checkout = (buyer: Record<string, unknown> = {}) => ({
    email: "anna@example.com",
    buyer: {
      first_name: "Anna",
      last_name: "Schmidt",
      phone: "+49301234567",
      address_1: "Invalidenstraße 1",
      address_2: null,
      city: "Berlin",
      province: null,
      postal_code: "10115",
      country_code: "de",
      ...buyer,
    },
    ip: "85.34.78.112",
    return_urls: { success: "http://localhost:8000/ok", failure: "http://localhost:8000/x" },
    basket: [{ id: "cali_1", kind: "item", name: "Kupa\nBüyük", quantity: 1, amount: 24000 }],
  })

  it("takes a plain address, a line break in a product name left alone", () => {
    expect(hostedCheckout.safeParse(checkout()).success).toBe(true)
  })

  it("refuses a control or format character in any address field", () => {
    for (const buyer of [
      { address_1: "Invalidenstraße\n1" },
      { city: "Ber\u0000lin" },
      { first_name: "An\u200Bna" },
      { address_2: "Hof\u202E" },
      { province: "Be\rrlin" },
      { postal_code: "101\t15" },
    ]) {
      expect(hostedCheckout.safeParse(checkout(buyer)).success).toBe(false)
    }
  })
})
