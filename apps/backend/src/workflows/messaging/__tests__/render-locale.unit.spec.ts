import { MESSAGE_TEMPLATES } from "../../../lib/messaging/templates"
import type { Brand } from "../../../lib/messaging/templates"
import { render } from "../deliver"
import { greetingIn, localeField } from "../loaders/types"

const brand: Brand = {
  shopName: "Example Shop",
  logoUrl: null,
  color: "#2f6feb",
  contactEmail: "help@shop.example",
  contactPhone: null,
  storefrontUrl: "https://shop.example",
}

const sample = MESSAGE_TEMPLATES["order.placed"].sample
const own = { subject: "Siparişiniz bizde {mağaza_adı}", sms: "Aldık {sipariş_no}" }

/** docs/24 E2: a send renders in its order's language. */
describe("render in the order's language", () => {
  it("writes an English order's e-mail and text in English", () => {
    const mail = render("order.placed", "email", sample, brand, { unsubscribeUrl: null }, "en")
    expect("subject" in mail && mail.subject).toBe("We've received your order (#1042)")
    expect("html" in mail && mail.html).toContain('<html lang="en">')
    const sms = render("order.placed", "sms", sample, brand, { unsubscribeUrl: null }, "en")
    expect(sms.text).toBe(
      "Example Shop: We've received your order #1042. Total ₺389,80. Thank you."
    )
  })

  it("writes the shop's English words into an English message (E3)", () => {
    const english = { subject: "Got it, {mağaza_adı}", sms: "Order {sipariş_no} received" }
    const context = { unsubscribeUrl: null, own: english }
    const mail = render("order.placed", "email", sample, brand, context, "en")
    expect("subject" in mail && mail.subject).toBe("Got it, Example Shop")
    expect("html" in mail && mail.html).toContain('<html lang="en">')
    const sms = render("order.placed", "sms", sample, brand, context, "en")
    expect(sms.text).toBe("Order 1042 received")
  })

  it("keeps the shop's own words in a Turkish message, and Turkish without a language", () => {
    const mail = render("order.placed", "email", sample, brand, { unsubscribeUrl: null, own })
    expect("subject" in mail && mail.subject).toBe("Siparişiniz bizde Example Shop")
    expect("html" in mail && mail.html).toContain('<html lang="tr">')
    const sms = render("order.placed", "sms", sample, brand, { unsubscribeUrl: null, own }, "tr")
    expect(sms.text).toBe("Aldık 1042")
  })
})

describe("a loader's language fields", () => {
  it("greets a nameless shopper in the order's language", () => {
    expect(greetingIn("tr")).toBe("Değerli müşterimiz")
    expect(greetingIn("en")).toBe("Dear customer")
  })

  it("names no language for a Turkish order: its send is as before", () => {
    expect(localeField("tr")).toEqual({})
    expect(localeField("en")).toEqual({ locale: "en" })
  })
})
