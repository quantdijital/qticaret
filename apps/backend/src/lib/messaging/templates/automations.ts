import { textsFor } from "../editable/texts"
import type { EditSpec } from "../editable/types"
import { messageText } from "../texts"
import { renderEmail } from "./layout"
import type { EmailBlock } from "./layout"
import type { Brand, EmailContent, EmailContext, MessageTemplate } from "./types"

/**
 * The ready-made marketing automations' e-mails (docs/27 M4). Each is
 * commercial: only to an address with e-mail consent, with its one-click
 * way out and the shop's commercial footer, as the cart reminder. Their
 * switches and values are under Pazarlama > Otomasyonlar; here the shop
 * rewords them (Ayarlar > Bildirimler), in each language (adr/0089).
 */

/** A promotion's code a welcome or win-back shows; the shop picks an active one. */
export interface AutomationCoupon {
  code: string
}

export interface WelcomeVars {
  customerName: string
  shopUrl: string | null
  coupon: AutomationCoupon | null
}

export interface ReviewRequestVars {
  customerName: string
  orderNumber: string
  /** What the order brought, each with its product page's reviews; at most a few. */
  items: { title: string; url: string | null }[]
}

export interface WinbackVars {
  customerName: string
  shopUrl: string | null
  coupon: AutomationCoupon | null
}

export interface PriceDropVars {
  customerName: string
  product: string
  variant: string | null
  /** The lowest price lately (`priceDropOf`), formatted. */
  before: string
  now: string
  productUrl: string | null
}

const SAMPLE_URL = "https://magaza.example"

// Commercial, so never required; Pazarlama > Otomasyonlar turns each on and off
const specOf = <V extends { customerName: string }>(
  key: string,
  tokens: Readonly<Record<string, string>> = {},
  values: (vars: V) => Readonly<Record<string, string>> = () => ({})
): EditSpec<V> => ({
  group: "marketing",
  required: false,
  switchedIn: "marketing",
  tokens: { mağaza_adı: "shop", müşteri_adı: "name", ...tokens },
  fields: {
    subject: `${key}.subject`,
    preheader: `${key}.preheader`,
    heading: `${key}.heading`,
    intro: `${key}.intro`,
  },
  values: (vars, brand) => ({ shop: brand.shopName, name: vars.customerName, ...values(vars) }),
})

const commercial = (
  brand: Brand,
  context: EmailContext | undefined,
  text: (field: "subject" | "preheader" | "heading" | "intro") => string,
  blocks: EmailBlock[]
): EmailContent =>
  renderEmail(brand, {
    subject: text("subject"),
    preheader: text("preheader"),
    heading: text("heading"),
    blocks: [{ kind: "paragraph", text: text("intro") }, ...blocks],
    footer: messageText("footer.commercial", {
      shop: brand.shopName,
      contact: brand.contactEmail ?? brand.shopName,
    }),
    unsubscribe: {
      label: messageText("footer.unsubscribe"),
      url: context?.unsubscribeUrl ?? null,
    },
  })

const couponBlocks = (coupon: AutomationCoupon | null): EmailBlock[] =>
  coupon
    ? [
        {
          kind: "summary",
          rows: [{ label: messageText("automation.coupon"), value: coupon.code, strong: true }],
        },
        { kind: "note", text: messageText("automation.coupon_note") },
      ]
    : []

const WELCOME = specOf<WelcomeVars>("automation_welcome")

/** "Hoş geldiniz": once to a new subscriber or member who consented. */
export const automationWelcome: MessageTemplate<WelcomeVars> = {
  name: "automation.welcome",
  kind: "commercial",
  channels: ["email"],
  retry: false,
  editable: WELCOME,
  email: (vars, brand, context) =>
    commercial(brand, context, textsFor(WELCOME, vars, brand, context?.own), [
      ...couponBlocks(vars.coupon),
      { kind: "button", label: messageText("automation_welcome.button"), url: vars.shopUrl },
    ]),
  sample: { customerName: "Ayşe", shopUrl: SAMPLE_URL, coupon: { code: "HOSGELDIN10" } },
}

const REVIEW = specOf<ReviewRequestVars>("automation_review", { sipariş_no: "number" }, (vars) => ({
  number: vars.orderNumber,
}))

/** "Ürünlerinizi değerlendirin": some days after an order is delivered. */
export const automationReviewRequest: MessageTemplate<ReviewRequestVars> = {
  name: "automation.review_request",
  kind: "commercial",
  channels: ["email"],
  retry: false,
  editable: REVIEW,
  email: (vars, brand, context) =>
    commercial(
      brand,
      context,
      textsFor(REVIEW, vars, brand, context?.own),
      vars.items.flatMap((item): EmailBlock[] => [
        { kind: "paragraph", text: item.title },
        { kind: "button", label: messageText("automation_review.button"), url: item.url },
      ])
    ),
  sample: {
    customerName: "Ayşe",
    orderNumber: "1042",
    items: [{ title: "Örnek ürün", url: `${SAMPLE_URL}/urun/ornek#degerlendirmeler` }],
  },
}

const WINBACK = specOf<WinbackVars>("automation_winback")

/** "Sizi özledik": once to a customer whose last order is long ago. */
export const automationWinback: MessageTemplate<WinbackVars> = {
  name: "automation.winback",
  kind: "commercial",
  channels: ["email"],
  retry: false,
  editable: WINBACK,
  email: (vars, brand, context) =>
    commercial(brand, context, textsFor(WINBACK, vars, brand, context?.own), [
      ...couponBlocks(vars.coupon),
      { kind: "button", label: messageText("automation_winback.button"), url: vars.shopUrl },
    ]),
  sample: { customerName: "Ayşe", shopUrl: SAMPLE_URL, coupon: null },
}

const named = (vars: PriceDropVars): string =>
  vars.variant ? `${vars.product} (${vars.variant})` : vars.product

const PRICE_DROP = specOf<PriceDropVars>(
  "automation_price_drop",
  { ürün_adı: "product" },
  (vars) => ({
    product: named(vars),
  })
)

/** "Listenizdeki ürünün fiyatı düştü": a wishlisted product got cheaper. */
export const automationPriceDrop: MessageTemplate<PriceDropVars> = {
  name: "automation.price_drop",
  kind: "commercial",
  channels: ["email"],
  retry: false,
  editable: PRICE_DROP,
  email: (vars, brand, context) =>
    commercial(brand, context, textsFor(PRICE_DROP, vars, brand, context?.own), [
      {
        kind: "summary",
        rows: [
          { label: messageText("automation_price_drop.before"), value: vars.before },
          { label: messageText("automation_price_drop.now"), value: vars.now, strong: true },
        ],
      },
      {
        kind: "button",
        label: messageText("automation_price_drop.button"),
        url: vars.productUrl,
      },
      { kind: "note", text: messageText("automation_price_drop.note") },
    ]),
  sample: {
    customerName: "Ayşe",
    product: "Örnek ürün",
    variant: null,
    before: "₺1.200,00",
    now: "₺990,00",
    productUrl: `${SAMPLE_URL}/urun/ornek`,
  },
}
