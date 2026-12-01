import { leadMessage, type LeadRequestInput } from "../lead-request"

const input: LeadRequestInput = {
  subject: "quote",
  customer_id: null,
  name: "Ayşe Yılmaz",
  email: "ayse@ornek.com",
  phone: "+905321234567",
  company: "Ornek Bıçak",
  website: "https://ornek.com/",
  monthly_orders: "1000-10000",
  current_platform: "ticimax",
  service: "Mağaza kurulumu",
  body: "",
  consent: true,
}

describe("leadMessage (lead forms, 2026-12-01)", () => {
  it("seals the person and company, keeps the size and service open", () => {
    expect(leadMessage(input)).toEqual({
      subject: "quote",
      order_number: null,
      customer_id: null,
      name: "Ayşe Yılmaz",
      email: "ayse@ornek.com",
      phone: "+905321234567",
      body: "",
      company: "Ornek Bıçak",
      website: "https://ornek.com/",
      product_id: null,
      details: {
        monthly_orders: "1000-10000",
        current_platform: "ticimax",
        service: "Mağaza kurulumu",
        consent: true,
      },
    })
  })

  it("puts no person's data in the open details", () => {
    const details = JSON.stringify(leadMessage(input).details)
    for (const value of [input.name, input.email, input.phone, input.company, input.website]) {
      expect(details).not.toContain(String(value))
    }
  })

  it("leaves out an unset platform, and a service on a demo", () => {
    const demo = leadMessage({ ...input, subject: "demo", current_platform: undefined })
    expect(demo.details).toEqual({ monthly_orders: "1000-10000", consent: true })
  })
})
