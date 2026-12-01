import { randomBytes } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MAX_PRODUCT_CARDS } from "../../lib/campaigns/email-doc"
import { unknownCampaignDocTokens, unknownCampaignTokens } from "../../lib/campaigns/tokens"
import type { CampaignSource } from "../../lib/campaigns/types"
import { docStats } from "../../lib/content"
import type { ContentDoc } from "../../lib/content"
import { ValidationError } from "../../lib/errors"
import { toSlug } from "../../lib/seo/slug"
import { assertCards, mediaOf } from "../content/rules"
import { assertCampaignSmsFits } from "./sms-length"
import { designTexts, hasContent, isEmailDesign } from "../../lib/email-design/schema"
import type { EmailDesign } from "../../lib/email-design/schema"
import { assertDesignRecords, assertHtmlAllowed, assertHtmlImages } from "../email-design/records"
import { translationsOf } from "../../lib/campaigns/languages"
import type { CampaignTranslations, CampaignUntranslated } from "../../lib/campaigns/languages"

/** An e-mail's body: the older content document (adr/0019) or a block e-mail (docs/27 M3). */
export type CampaignBody = ContentDoc | EmailDesign

/** A campaign as staff write it (adr/0050 §4). */
export interface CampaignDraft {
  name: string
  channel: "email" | "sms"
  audience: CampaignSource[]
  subject: string | null
  preheader: string | null
  body: CampaignBody | null
  sms_text: string | null
  /** docs/27 M3: the e-mail in other languages, and what a recipient whose language it lacks gets. */
  translations?: CampaignTranslations | null
  untranslated?: CampaignUntranslated
}

const refuseTokens = (text: string | null, field: string) => {
  if (text && unknownCampaignTokens(text).length > 0) {
    throw new ValidationError("campaigns.token_unknown", { field })
  }
}

/**
 * What a campaign may hold (adr/0050 §4): only known `{belirteç}`s; in an
 * e-mail, images from the shop's media library, cards for products and
 * categories that exist, four product cards at most; a text of three
 * parts at most as it would go at its longest (smsPartsOf): its links with
 * the campaign's utm, the longest name, its shop name and opt-out line.
 */
export async function checkContent(
  container: MedusaContainer,
  draft: CampaignDraft,
  utmCampaign: string
) {
  refuseTokens(draft.subject, "subject")
  refuseTokens(draft.preheader, "preheader")
  refuseTokens(draft.sms_text, "sms_text")
  await checkBody(container, draft.body, "body")
  // Each language's e-mail is held to the same rules as the Turkish
  for (const [locale, translation] of Object.entries(translationsOf(draft.translations))) {
    if (!translation) {
      continue
    }
    const at = `translations.${locale}`
    refuseTokens(translation.subject, `${at}.subject`)
    refuseTokens(translation.preheader, `${at}.preheader`)
    refuseTokens(translation.sms ?? null, `${at}.sms`)
    await checkBody(container, translation.body as CampaignBody | null, `${at}.body`)
  }
  // Every text as a recipient gets it (docs/27 M3): each language with its
  // own opt-out line, the Turkish sent to a reader it lacks with theirs
  await assertCampaignSmsFits(container, {
    sms_text: draft.sms_text,
    utm_campaign: utmCampaign,
    translations: draft.translations,
    untranslated: draft.untranslated,
  })
}

/** An e-mail body's tokens, pictures and cards (adr/0050 §4, docs/27 M3). */
async function checkBody(container: MedusaContainer, body: CampaignBody | null, field: string) {
  if (body && isEmailDesign(body)) {
    const texts = designTexts(body)
    if (
      texts.lines.some((line) => unknownCampaignTokens(line).length > 0) ||
      texts.docs.some((doc) => unknownCampaignDocTokens(doc).length > 0)
    ) {
      throw new ValidationError("campaigns.token_unknown", { field })
    }
    await assertHtmlAllowed(container, body, field)
    await assertHtmlImages(container, body, field)
    await assertDesignRecords(container, body, field)
  } else if (body) {
    if (unknownCampaignDocTokens(body).length > 0) {
      throw new ValidationError("campaigns.token_unknown", { field })
    }
    const stats = docStats(body)
    if (new Set(stats.cards.product).size > MAX_PRODUCT_CARDS) {
      throw new ValidationError("campaigns.too_many_products", { field })
    }
    await mediaOf(
      container,
      stats.images.map((image) => image.src),
      field
    )
    await assertCards(container, body)
  }
}

/** Whether the campaign has what its channel needs to go: a subject and a body, or a text. */
export function assertComplete(campaign: {
  channel: string
  subject: string | null
  body: unknown
  sms_text: string | null
}): void {
  if (campaign.channel === "sms") {
    if (!campaign.sms_text?.trim()) {
      throw new ValidationError("campaigns.content_missing", { field: "sms_text" })
    }
    return
  }
  const body = campaign.body as CampaignBody | null
  if (!campaign.subject?.trim()) {
    throw new ValidationError("campaigns.content_missing", { field: "subject" })
  }
  const empty = !body || (isEmailDesign(body) ? !hasContent(body) : body.content.length === 0)
  if (empty) {
    throw new ValidationError("campaigns.content_missing", { field: "body" })
  }
}

/** A campaign's `utm_campaign`: its name as a slug, made unique. */
export const utmCodeOf = (name: string): string =>
  `${toSlug(name, 40) || "kampanya"}-${randomBytes(3).toString("hex")}`
