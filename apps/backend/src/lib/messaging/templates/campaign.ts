import { composeSms } from "../../campaigns/sms"
import { messageText } from "../texts"
import { renderEmail } from "./layout"
import type { EmailBlock } from "./layout"
import type { Brand, EmailContext, MessageTemplate } from "./types"
import { withUnsubscribe } from "../../email-design/slots"
import type { CompiledDesign } from "../../email-design/slots"

/** The shop's legal identity as a bulk message's footer names it. */
export interface CampaignLegal {
  company_title: string | null
  mersis: string | null
}

/** The shop's title and MERSİS for the footer (adr/0050 §4); null while neither is set. */
export function campaignLegalLine(legal: CampaignLegal): string | null {
  const parts = [
    legal.company_title,
    legal.mersis ? messageText("campaign.mersis", { mersis: legal.mersis }) : null,
  ].filter((part): part is string => Boolean(part))
  return parts.length > 0 ? parts.join(" · ") : null
}

/**
 * The preview's made-up stand-ins (F9.3) for what a shop has not filled in
 * yet: its legal identity, its way to refuse a text. What the shop has set
 * takes their place (`previewVars`).
 */
export const CAMPAIGN_SAMPLE = {
  text: "Hafta sonuna özel %20 indirim!",
  shopName: "Örnek Mağaza",
  optOut: "Ret için ORNEK yazıp 0000'e gönderin.",
  legal: { company_title: "Örnek Ticaret Ltd. Şti.", mersis: "0123456789000015" },
} as const

/**
 * A bulk message as one recipient gets it (adr/0050 §4), made by the
 * campaign's loader: the shop's details and the recipient's name filled
 * in, links with the campaign's utm, product prices read at send time.
 */
export interface CampaignVars {
  subject: string
  preheader: string
  blocks: EmailBlock[]
  /** The shop's title and MERSİS number (the `legal` settings); null while unset. */
  legal: string | null
  /** The text as it goes: the shop's name and the way to refuse already at its end. */
  sms: string
  /** A test send to the staff member themselves: marked so. */
  test: boolean
  /**
   * A block e-mail (docs/27 M3), compiled when it was prepared, the
   * recipient's name in place; its way out still a slot. Null: the older
   * body, drawn from `blocks` by the classic layout, as before.
   */
  design?: CompiledDesign | null
}

const subjectOf = (vars: CampaignVars): string =>
  vars.test ? messageText("campaign.test_subject", { subject: vars.subject }) : vars.subject

/** The older body (a content document) in the layout every template shares: unchanged by M3. */
const classicEmail = (vars: CampaignVars, brand: Brand, context?: EmailContext) =>
  renderEmail(brand, {
    subject: subjectOf(vars),
    preheader: vars.preheader,
    heading: "",
    blocks: vars.blocks,
    footer: [
      messageText("footer.commercial", {
        shop: brand.shopName,
        contact: brand.contactEmail ?? brand.shopName,
      }),
      vars.legal,
    ]
      .filter(Boolean)
      .join(" "),
    unsubscribe: {
      label: messageText("footer.unsubscribe"),
      url: context?.unsubscribeUrl ?? null,
    },
  })

/**
 * `marketing.campaign` (adr/0050): commercial, so deliver() sends it only
 * with consent on the channel, and the e-mail carries its one-click way
 * out. A failed send may be tried again: the loader reads the campaign
 * and the recipient from their ids.
 */
export const campaignMessage: MessageTemplate<CampaignVars> = {
  name: "marketing.campaign",
  kind: "commercial",
  channels: ["email", "sms"],
  retry: true,
  email: (vars, brand, context) =>
    vars.design
      ? {
          subject: subjectOf(vars),
          ...withUnsubscribe(vars.design, context?.unsubscribeUrl ?? null),
        }
      : classicEmail(vars, brand, context),
  sms: (vars) => (vars.test ? messageText("campaign.test_sms", { text: vars.sms }) : vars.sms),
  sample: {
    subject: "Hafta sonuna özel %20 indirim",
    preheader: "Seçili ürünlerde pazar gecesine kadar sepette %20 indirim.",
    blocks: [
      { kind: "heading", text: "Merhaba Ayşe," },
      {
        kind: "rich",
        runs: [
          { text: "Seçili ürünlerde " },
          { text: "pazar gecesine kadar", bold: true },
          { text: " sepette %20 indirim." },
        ],
      },
      {
        kind: "products",
        cards: [
          {
            title: "Örnek ürün",
            url: null,
            image: null,
            price: "₺399,90",
            before: "₺499,90",
          },
        ],
      },
    ],
    legal: campaignLegalLine(CAMPAIGN_SAMPLE.legal),
    sms: composeSms(CAMPAIGN_SAMPLE.text, CAMPAIGN_SAMPLE.shopName, CAMPAIGN_SAMPLE.optOut),
    test: false,
  },
}
