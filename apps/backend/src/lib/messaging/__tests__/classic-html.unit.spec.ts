import { withMessageLocale } from "../locale"
import { MESSAGE_TEMPLATES } from "../templates"
import type { Brand, EmailContext, MessageTemplate } from "../templates"

/**
 * docs/27 M3 (transactional bodies): a shop that never opens the block
 * editor sends what it sent before, byte for byte. The whole HTML and
 * text of the four order e-mails the editor offers first, in Turkish and
 * English, from their samples and the variants that walk their branches;
 * the snapshot was written before the templates were split into parts.
 */

const brand: Brand = {
  shopName: "Örnek Mağaza",
  logoUrl: "https://cdn.magaza.example/logo.png",
  color: "#2f6feb",
  contactEmail: "destek@magaza.example",
  contactPhone: "+905321234567",
  storefrontUrl: "https://magaza.example",
}

type Vars = Record<string, unknown>

const placed = MESSAGE_TEMPLATES["order.placed"].sample as unknown as Vars
const parcel = MESSAGE_TEMPLATES["order.shipped"].sample as unknown as Vars
const invoice = MESSAGE_TEMPLATES["order.invoiced"].sample as unknown as Vars

const VARIANTS: Record<string, [string, Vars][]> = {
  "order.placed": [
    ["sample", placed],
    ["card", { ...placed, payment: "card", bank: null, orderUrl: "https://magaza.example/s/1" }],
    ["cash", { ...placed, payment: "cash_on_delivery", discount: "-₺20,00" }],
    ["unshipped", { ...placed, ships: false, contracts: false }],
    ["no deadline", { ...placed, bank: { ...(placed["bank"] as object), deadline: null } }],
  ],
  "order.shipped": [
    ["sample", parcel],
    ["own delivery", { ...parcel, carrier: null, trackingNumber: null, trackingUrl: null }],
    [
      "add-ons",
      {
        ...parcel,
        items: [
          {
            title: "<b>Bıçak</b>",
            detail: "20 cm",
            quantity: 1,
            addons: [{ label: "İsim", value: "A&B", amount: "₺35,00" }],
            nonWithdrawable: true,
          },
        ],
      },
    ],
  ],
  "order.delivered": [["sample", parcel]],
  "order.invoiced": [
    ["sample", invoice],
    ["no link", { ...invoice, orderUrl: null }],
  ],
}

const OWN = {
  subject: "Kendi konumuz {sipariş_no}",
  heading: "Merhaba {müşteri_adı}",
  intro: "Birinci satır\nİkinci satır {mağaza_adı}",
}

describe.each(Object.keys(VARIANTS))("%s, classic layout", (name) => {
  const template = MESSAGE_TEMPLATES[
    name as keyof typeof MESSAGE_TEMPLATES
  ] as MessageTemplate<unknown>
  describe.each(["tr", "en"] as const)("%s", (locale) => {
    it.each(VARIANTS[name] ?? [])("%s renders exactly as before", (_label, vars) => {
      const email = template.email
      if (!email) {
        throw new Error(`${name} has no e-mail`)
      }
      const context: EmailContext = { unsubscribeUrl: null }
      expect(withMessageLocale(locale, () => email(vars, brand, context))).toMatchSnapshot()
    })
  })

  it("keeps the shop's own words as before", () => {
    const email = template.email
    if (!email) {
      throw new Error(`${name} has no e-mail`)
    }
    const context: EmailContext = { unsubscribeUrl: null, own: OWN }
    const vars = (VARIANTS[name]?.[0]?.[1] ?? {}) as unknown
    expect(email(vars, brand, context)).toMatchSnapshot()
  })
})
