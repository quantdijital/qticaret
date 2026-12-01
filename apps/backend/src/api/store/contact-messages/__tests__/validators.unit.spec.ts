import { StorePostContactMessage, websiteOf } from "../validators"

const contact = {
  name: "  Ayşe   Yılmaz ",
  email: "Ayse@Ornek.com",
  subject: "order",
  body: "Siparişim nerede kaldı acaba?",
}

const lead = {
  name: "Ayşe Yılmaz",
  email: "ayse@ornek.com",
  subject: "demo",
  company: "  Ornek   Bıçak ",
  monthly_orders: "100-1000",
  consent: true,
}

const parse = (body: Record<string, unknown>) => StorePostContactMessage.safeParse(body)

describe("StorePostContactMessage", () => {
  it("takes a contact message as before", () => {
    const parsed = parse(contact)
    expect(parsed.success).toBe(true)
    expect(parsed.data).toMatchObject({
      name: "Ayşe Yılmaz",
      email: "ayse@ornek.com",
      phone: null,
      order_number: null,
    })
  })

  it("refuses a lead's fields on a contact message", () => {
    expect(parse({ ...contact, company: "Ornek" }).success).toBe(false)
    expect(parse({ ...contact, body: "kısa" }).success).toBe(false)
  })

  it("takes a demo request with the message left out", () => {
    const parsed = parse(lead)
    expect(parsed.success).toBe(true)
    expect(parsed.data).toEqual({
      name: "Ayşe Yılmaz",
      email: "ayse@ornek.com",
      phone: null,
      subject: "demo",
      company: "Ornek Bıçak",
      website: null,
      monthly_orders: "100-1000",
      service: null,
      body: "",
      consent: true,
    })
  })

  it("takes a quote with its service, website and platform", () => {
    const parsed = parse({
      ...lead,
      subject: "quote",
      website: "ornek.com.tr",
      current_platform: "ikas",
      service: " Mağaza   kurulumu ",
      phone: "0532 123 45 67",
      body: "Bir teklif rica ederim.",
    })
    expect(parsed.success).toBe(true)
    expect(parsed.data).toMatchObject({
      website: "https://ornek.com.tr/",
      current_platform: "ikas",
      service: "Mağaza kurulumu",
      phone: "+905321234567",
    })
  })

  it("needs the company, the size and the consent", () => {
    expect(parse({ ...lead, company: "" }).success).toBe(false)
    expect(parse({ ...lead, monthly_orders: undefined }).success).toBe(false)
    expect(parse({ ...lead, monthly_orders: "5" }).success).toBe(false)
    expect(parse({ ...lead, consent: undefined }).success).toBe(false)
    expect(parse({ ...lead, consent: false }).success).toBe(false)
  })

  it("refuses a platform off the list, an order number, a service on a demo", () => {
    expect(parse({ ...lead, current_platform: "magento" }).success).toBe(false)
    expect(parse({ ...lead, order_number: "12" }).success).toBe(false)
    const parsed = parse({ ...lead, service: "Kurulum" })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.message).toBe("contact_messages.service_quote_only")
  })

  it("names a bad website and a bad phone", () => {
    const site = parse({ ...lead, website: "javascript:alert(1)" })
    expect(site.success).toBe(false)
    expect(site.error?.issues[0]?.message).toBe("contact_messages.website_invalid")
    const phone = parse({ ...lead, phone: "12" })
    expect(phone.error?.issues[0]?.message).toBe("contact_messages.phone_invalid")
  })
})

describe("websiteOf", () => {
  it("adds the scheme and keeps http(s) addresses with a dotted host", () => {
    expect(websiteOf("ornek.com")).toBe("https://ornek.com/")
    expect(websiteOf("http://www.ornek.com/magaza")).toBe("http://www.ornek.com/magaza")
  })

  it("refuses other schemes, bare hosts and credentials", () => {
    expect(websiteOf("ftp://ornek.com")).toBeNull()
    expect(websiteOf("localhost")).toBeNull()
    expect(websiteOf("https://a:b@ornek.com")).toBeNull()
    expect(websiteOf("data:text/html,x")).toBeNull()
  })
})
