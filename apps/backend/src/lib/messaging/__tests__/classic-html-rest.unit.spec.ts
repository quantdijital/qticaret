import { withMessageLocale } from "../locale"
import { MESSAGE_TEMPLATES } from "../templates"
import type { Brand, EmailContext, MessageTemplate } from "../templates"

/**
 * docs/27 M3 (the rest of the transactional bodies): a shop that never
 * opens the block editor sends what it sent before, byte for byte. The
 * whole HTML and text of the returns, payment link, booking, gift card,
 * order link and note, payment, account and stock e-mails, in Turkish and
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

const sample = (name: keyof typeof MESSAGE_TEMPLATES): Vars =>
  MESSAGE_TEMPLATES[name].sample as unknown as Vars

const ret = sample("return.requested")
const refused = sample("return.refused")
const link = sample("payment_link.sent")
const booking = sample("booking.confirmed")
const cancel = sample("booking.cancelled")
const gift = sample("gift_card.issued")
const verify = sample("account.verify_email")

const VARIANTS: Record<string, [string, Vars][]> = {
  "return.requested": [
    ["sample", ret],
    ["exchange", { ...ret, kind: "exchange" }],
  ],
  "return.approved": [
    ["sample", ret],
    ["exchange", { ...ret, kind: "exchange" }],
    ["own code", { ...ret, returnCarrier: null }],
    ["no code", { ...ret, returnCode: null, returnCarrier: null }],
  ],
  "return.refunded": [
    ["sample", ret],
    ["with refused", { ...refused, amount: "₺60,00" }],
  ],
  "return.refused": [
    ["sample", refused],
    ["all refused", { ...refused, taken: false }],
    ["exchange", { ...refused, kind: "exchange" }],
  ],
  "return.canceled": [
    ["sample", ret],
    ["exchange", { ...ret, kind: "exchange" }],
  ],
  "payment_link.sent": [
    ["sample", link],
    ["no discount", { ...link, discount: null }],
  ],
  "booking.confirmed": [
    ["sample", booking],
    ["no online cancel", { ...booking, onlineCancel: false }],
    ["no terms", { ...booking, terms: [] }],
    ["vouchers off", { ...booking, voucherUrl: null, voucherOffNote: "" }],
    ["own voucher note", { ...booking, voucherUrl: null, voucherOffNote: "<b>Kendi</b> notumuz" }],
    ["no voucher link", { ...booking, voucherUrl: null }],
  ],
  "booking.reminder": [
    ["sample", booking],
    ["vouchers off", { ...booking, voucherUrl: null, voucherOffNote: "" }],
  ],
  "booking.cancelled": [
    ["sample", cancel],
    ["by hand", { ...cancel, byHand: true }],
    ["no refund", { ...cancel, refund: null, orderUrl: null }],
  ],
  "booking.departure_cancelled": [["sample", sample("booking.departure_cancelled")]],
  "gift_card.issued": [
    ["sample", gift],
    [
      "anonymous, two cards",
      {
        ...gift,
        recipientName: null,
        senderName: null,
        message: null,
        cards: [
          { code: "GIFT-AAAA-BBBB-CCCC-DDDD", value: "₺100,00" },
          { code: "GIFT-EEEE-FFFF-GGGG-HHHH", value: "₺100,00" },
        ],
        shopUrl: null,
      },
    ],
  ],
  "order.access_link": [["sample", sample("order.access_link")]],
  "order.note": [["sample", sample("order.note")]],
  "payment.failed": [["sample", sample("payment.failed")]],
  "account.password_reset": [["sample", sample("account.password_reset")]],
  "account.verify_email": [
    ["sample", verify],
    ["code only", { ...verify, verifyUrl: null, expiresAt: null }],
  ],
  "account.migration_invite": [
    ["sample", sample("account.migration_invite")],
    // An account here already: the sign-in page, the same key (PR #710 security review M2)
    [
      "sign in",
      {
        registerUrl: "https://magaza.example/hesap/giris?davet=ornek",
        signIn: true,
      },
    ],
  ],
  "stock.alert_confirm": [["sample", sample("stock.alert_confirm")]],
  "stock.back_in_stock": [
    ["sample", sample("stock.back_in_stock")],
    ["no page", { ...sample("stock.back_in_stock"), productUrl: null }],
  ],
}

const OWN = {
  subject: "Kendi konumuz {mağaza_adı}",
  heading: "Merhaba {müşteri_adı}",
  intro: "Birinci satır\nİkinci satır {mağaza_adı}",
}

const emailOf = (name: string) => {
  const template = MESSAGE_TEMPLATES[
    name as keyof typeof MESSAGE_TEMPLATES
  ] as MessageTemplate<unknown>
  const email = template.email
  if (!email) {
    throw new Error(`${name} has no e-mail`)
  }
  return email
}

describe.each(Object.keys(VARIANTS))("%s, classic layout", (name) => {
  describe.each(["tr", "en"] as const)("%s", (locale) => {
    it.each(VARIANTS[name] ?? [])("%s renders exactly as before", (_label, vars) => {
      const context: EmailContext = { unsubscribeUrl: null }
      expect(withMessageLocale(locale, () => emailOf(name)(vars, brand, context))).toMatchSnapshot()
    })
  })

  it("keeps the shop's own words as before", () => {
    const context: EmailContext = { unsubscribeUrl: null, own: OWN }
    const vars = (VARIANTS[name]?.[0]?.[1] ?? {}) as unknown
    expect(emailOf(name)(vars, brand, context)).toMatchSnapshot()
  })
})
