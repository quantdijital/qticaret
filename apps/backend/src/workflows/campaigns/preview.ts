import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type { CampaignChannel } from "../../lib/campaigns/types"
import { contentIn } from "../../lib/campaigns/languages"
import type { MessageLocale } from "../../lib/errors/messages"
import { emailLinkUrl } from "../../lib/messaging/links"
import { DEFAULT_MESSAGE_LOCALE, withMessageLocale } from "../../lib/messaging/locale"
import { CAMPAIGNS_MODULE } from "../../modules/campaigns"
import { brandOf } from "../messaging/brand"
import { personalise, prepareCampaign, renderCampaign } from "./prepare"
import { campaignOf } from "./save"
import { longestSms } from "./sms-length"

/**
 * The token a preview's way out carries: the link where it would be, in
 * its look, but no token of ours (`recipientOfToken` wants a keyed hash
 * and its signature), so the unsubscribe page refuses it and a click on
 * it withdraws no one's consent.
 */
export const PREVIEW_UNSUBSCRIBE_TOKEN = "preview"

export type CampaignPreview =
  { subject: string; preheader: string; html: string } | { text: string; parts: number }

export interface PreviewInput {
  id: string
  /** The staff member asking: their own first name stands in for `{ad}`. */
  user_id: string
  /** The campaign's own channel unless another is asked. */
  channel?: CampaignChannel | undefined
  /** The language shown (docs/27 M3): its content, footer and way out; Turkish by default. */
  locale?: MessageLocale | undefined
}

/**
 * GET /admin/bulk-messages/:id/preview (adr/0050 §10): the campaign as it
 * would go now, for one sample recipient, the staff member asking. Made
 * as every send is (prepareCampaign → personalise → renderCampaign): the
 * shop's details, prices and paths read now, the footer and the opt-out
 * line in place. No customer is read, nothing is sent or counted.
 */
export async function campaignPreview(
  container: MedusaContainer,
  input: PreviewInput
): Promise<CampaignPreview> {
  const campaign = await campaignOf(container.resolve(CAMPAIGNS_MODULE), input.id)
  const channel = input.channel ?? campaign.channel
  const locale =
    channel === "sms" ? DEFAULT_MESSAGE_LOCALE : (input.locale ?? DEFAULT_MESSAGE_LOCALE)
  return withMessageLocale(locale, () => previewIn(container, input, campaign, channel, locale))
}

async function previewIn(
  container: MedusaContainer,
  input: PreviewInput,
  campaign: Awaited<ReturnType<typeof campaignOf>>,
  channel: CampaignChannel,
  locale: MessageLocale
): Promise<CampaignPreview> {
  const [[user], brand, prepared] = await Promise.all([
    container
      .resolve(Modules.USER)
      .listUsers({ id: input.user_id }, { select: ["first_name"], take: 1 }),
    brandOf(container),
    prepareCampaign(container, { ...contentIn(campaign, locale), channel }),
  ])
  const vars = personalise(prepared, user?.first_name ?? null)
  const leave = emailLinkUrl(
    "unsubscribe",
    PREVIEW_UNSUBSCRIBE_TOKEN,
    brand.storefrontUrl,
    undefined,
    locale
  )
  const rendered = renderCampaign(channel, vars, brand, leave)
  if (rendered.channel === "sms") {
    // The parts as the save check and audience-preview count them: at the
    // longest name, so the shown text (the staff member's name) may be shorter
    return { text: rendered.text, parts: longestSms(prepared, brand).parts }
  }
  return { subject: rendered.email.subject, preheader: vars.preheader, html: rendered.email.html }
}
