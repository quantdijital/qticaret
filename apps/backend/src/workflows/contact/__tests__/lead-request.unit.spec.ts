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

const consent = { privacy_version: 3, consented_at: "2026-12-01T09:00:00.000Z" }

describe("leadMessage (lead forms, 2026-12-01)", () => {
  it("seals the person, company and service, keeps the size and consent open", () => {
    expect(leadMessage(input, consent)).toEqual({
      subject: "quote",
      order_number: null,
      customer_id: null,
      name: "Ayşe Yılmaz",
      email: "ayse@ornek.com",
      phone: "+905321234567",
      body: "",
      company: "Ornek Bıçak",
      website: "https://ornek.com/",
      service: "Mağaza kurulumu",
      product_id: null,
      details: {
        monthly_orders: "1000-10000",
        current_platform: "ticimax",
        consent: true,
        privacy_version: 3,
        consented_at: "2026-12-01T09:00:00.000Z",
      },
    })
  })

  it("puts no person's data, nor the service, in the open details", () => {
    const details = JSON.stringify(leadMessage(input, consent).details)
    for (const value of [
      input.name,
      input.email,
      input.phone,
      input.company,
      input.website,
      input.service,
    ]) {
      expect(details).not.toContain(String(value))
    }
  })

  it("leaves out an unset platform, and a service on a demo; keeps a missing notice as null", () => {
    const demo = leadMessage(
      { ...input, subject: "demo", current_platform: undefined },
      { ...consent, privacy_version: null }
    )
    expect(demo).not.toHaveProperty("service")
    expect(demo.details).toEqual({
      monthly_orders: "1000-10000",
      consent: true,
      privacy_version: null,
      consented_at: "2026-12-01T09:00:00.000Z",
    })
  })
})
