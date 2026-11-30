import type { MedusaContainer } from "@medusajs/framework/types"
import { composeSms } from "../../lib/campaigns/sms"
import { fillName } from "../../lib/campaigns/tokens"
import { campaignLink } from "../../lib/campaigns/utm"
import { MAX_PRODUCT_CARDS, emailBlocksOf, mapBlockTexts } from "../../lib/campaigns/email-doc"
import { docStats } from "../../lib/content"
import type { ContentDoc } from "../../lib/content"
import { MESSAGE_TEMPLATES } from "../../lib/messaging/templates"
import type { Brand, CampaignVars, EmailContent } from "../../lib/messaging/templates"
import { campaignLegalLine } from "../../lib/messaging/templates/campaign"
import type { EmailBlock } from "../../lib/messaging/templates/layout"
import { fillShopText } from "../../lib/shop/tokens"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type { LegalSettings, MarketingSettings } from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { brandOf } from "../messaging/brand"
import { greetingIn, personName } from "../messaging/loaders/types"
import { currentMessageLocale } from "../../lib/messaging/locale"
import type { MessageLocale } from "../../lib/errors/messages"
import { shopInfoValues } from "../shop/info-values"
import { categoryLinks, productCards } from "./cards"
import { prepareDesign } from "./design"
import { isEmailDesign } from "../../lib/email-design/schema"
import { withName } from "../../lib/email-design/slots"
import type { CompiledDesign } from "../../lib/email-design/slots"

/** What a campaign's message is made from: its record's own fields. */
export interface CampaignContent {
  channel: "email" | "sms"
  subject: string | null
  preheader: string | null
  body: unknown
  sms_text: string | null
  utm_campaign: string
}

/** The message every recipient shares, the shop's details in place; `{ad}` still to fill. */
export interface PreparedCampaign {
  subject: string
  preheader: string
  blocks: EmailBlock[]
  legal: string | null
  sms: string
  /** Who `{ad}` is for a recipient without a first name, in the language it was prepared in. */
  greeting?: string
  /** A block e-mail compiled (docs/27 M3), with its size; none for the older body and a text. */
  design?: (CompiledDesign & { bytes: number; clipped: boolean }) | null
}

// Addresses written in a text, for their utm (adr/0050 §4)
const URL_IN_TEXT = /https?:\/\/[^\s<>"]+/gi

/**
 * The SMS opt-out line in the language being prepared (docs/27 M3): the
 * shop's own for it, else the Turkish one, so a text never goes without.
 */
export function optOutLineIn(
  marketing: Pick<MarketingSettings, "sms_opt_out_text" | "sms_opt_out_translations">,
  locale: MessageLocale
): string {
  const own = locale === "tr" ? null : marketing.sms_opt_out_translations[locale]
  return own?.trim() ? own : (marketing.sms_opt_out_text ?? "")
}

/**
 * The campaign as every recipient gets it, read now: prices, paths, the
 * shop's details; in the language of the `withMessageLocale` around it.
 */
export async function prepareCampaign(
  container: MedusaContainer,
  campaign: CampaignContent
): Promise<PreparedCampaign> {
  const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  const [brand, values, legal, marketing] = await Promise.all([
    brandOf(container),
    shopInfoValues(container),
    settings.getSection("legal") as Promise<unknown> as Promise<LegalSettings>,
    settings.getSection("marketing") as Promise<unknown> as Promise<MarketingSettings>,
  ])
  const fill = (text: string) => fillShopText(text, values)
  const link = (href: string) =>
    campaignLink(href, brand.storefrontUrl, campaign.channel, campaign.utm_campaign)
  if (campaign.channel === "sms") {
    const text = fill(campaign.sms_text ?? "").replace(URL_IN_TEXT, (url) => link(url) ?? url)
    return {
      subject: "",
      preheader: "",
      blocks: [],
      legal: null,
      sms: composeSms(text, brand.shopName, optOutLineIn(marketing, currentMessageLocale())),
      greeting: greetingIn(currentMessageLocale()),
    }
  }
  if (isEmailDesign(campaign.body)) {
    const subject = fill(campaign.subject ?? "")
    const preheader = fill(campaign.preheader ?? "")
    const legalLine = campaignLegalLine(legal)
    const design = await prepareDesign(container, campaign.body, {
      subject,
      preheader,
      link,
      fill,
      brand,
      legal,
      legalLine,
    })
    return {
      subject,
      preheader,
      blocks: [],
      legal: legalLine,
      sms: "",
      greeting: greetingIn(currentMessageLocale()),
      design,
    }
  }
  const doc = (campaign.body ?? { type: "doc", content: [] }) as ContentDoc
  const { cards } = docStats(doc)
  const [products, categories] = await Promise.all([
    productCards(container, [...new Set(cards.product)].slice(0, MAX_PRODUCT_CARDS), link),
    categoryLinks(container, [...new Set(cards.category)], link),
  ])
  return {
    subject: fill(campaign.subject ?? ""),
    preheader: fill(campaign.preheader ?? ""),
    blocks: emailBlocksOf(doc, { link, fill, products, categories }),
    legal: campaignLegalLine(legal),
    sms: "",
    greeting: greetingIn(currentMessageLocale()),
  }
}

/**
 * The message for one recipient: their first name for `{ad}` when a
 * customer record gives one that passes the link filter (adr/0036 Ek),
 * else the greeting every shopper gets.
 */
export function personalise(
  prepared: PreparedCampaign,
  firstName: string | null,
  test = false
): CampaignVars {
  const name = personName(firstName) ?? prepared.greeting ?? greetingIn("tr")
  const fillOne = (text: string) => fillName(text, name)
  return {
    subject: fillOne(prepared.subject),
    preheader: fillOne(prepared.preheader),
    blocks: mapBlockTexts(prepared.blocks, fillOne),
    legal: prepared.legal,
    sms: fillOne(prepared.sms),
    test,
    design: prepared.design ? withName(prepared.design, name) : null,
  }
}

/** What a message carries: an e-mail's subject, HTML and text, or a text alone. */
export type RenderedCampaign =
  { channel: "email"; email: EmailContent } | { channel: "sms"; text: string }

/**
 * The message for one recipient as `marketing.campaign` makes it, the
 * same call deliver() makes for every send of the dispatch (its `render`):
 * the test send and the preview go through it, so neither can differ from
 * what goes out. An e-mail carries its way out at `unsubscribeUrl`; a
 * text has its opt-out line written in (composeSms).
 */
export function renderCampaign(
  channel: "email" | "sms",
  vars: CampaignVars,
  brand: Brand,
  unsubscribeUrl: string | null
): RenderedCampaign {
  const template = MESSAGE_TEMPLATES["marketing.campaign"]
  if (channel === "sms") {
    return { channel, text: template.sms?.(vars, brand) ?? "" }
  }
  if (!template.email) {
    throw new Error("campaigns: marketing.campaign has no e-mail form")
  }
  return { channel, email: template.email(vars, brand, { unsubscribeUrl }) }
}
