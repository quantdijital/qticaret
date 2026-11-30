import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type { EmailDesign } from "../../lib/email-design/schema"
import type { MessageLocale } from "../../lib/errors/messages"
import { emailLinkUrl } from "../../lib/messaging/links"
import { DEFAULT_MESSAGE_LOCALE, withMessageLocale } from "../../lib/messaging/locale"
import { CAMPAIGNS_MODULE } from "../../modules/campaigns"
import { brandOf } from "../messaging/brand"
import { checkContent } from "./content"
import { personalise, prepareCampaign, renderCampaign } from "./prepare"
import { PREVIEW_UNSUBSCRIBE_TOKEN } from "./preview"
import { campaignOf } from "./save"

export interface DraftRender {
  subject: string
  preheader: string
  html: string
  text: string
  /** The HTML's size; past Gmail's ~102 KB the message is clipped there. */
  bytes: number
  clipped: boolean
}

/**
 * POST /admin/bulk-messages/:id/render (docs/27 M3): the block e-mail as
 * the editor holds it, not yet saved, made exactly as a send makes it
 * (prepareCampaign → personalise → renderCampaign) for the staff member
 * as its sample recipient. Checked as a save is: known tokens only, the
 * media library's pictures, published products, coded promotions; so the
 * preview can show nothing a save would refuse. Nothing is stored or sent.
 */
export async function renderCampaignDraft(
  container: MedusaContainer,
  input: {
    id: string
    user_id: string
    subject: string | null
    preheader: string | null
    body: EmailDesign
    /** The footer's and way out's language (docs/27 M3); Turkish by default. */
    locale?: MessageLocale | undefined
  }
): Promise<DraftRender> {
  const locale = input.locale ?? DEFAULT_MESSAGE_LOCALE
  return withMessageLocale(locale, () => renderIn(container, input, locale))
}

async function renderIn(
  container: MedusaContainer,
  input: Parameters<typeof renderCampaignDraft>[1],
  locale: MessageLocale
): Promise<DraftRender> {
  const campaign = await campaignOf(container.resolve(CAMPAIGNS_MODULE), input.id)
  const draft = {
    channel: "email" as const,
    subject: input.subject,
    preheader: input.preheader,
    body: input.body,
    sms_text: null,
    utm_campaign: campaign.utm_campaign,
  }
  await checkContent(
    container,
    { ...draft, name: campaign.name, audience: [{ kind: "all_consented" }] },
    campaign.utm_campaign
  )
  const [[user], brand, prepared] = await Promise.all([
    container
      .resolve(Modules.USER)
      .listUsers({ id: input.user_id }, { select: ["first_name"], take: 1 }),
    brandOf(container),
    prepareCampaign(container, draft),
  ])
  const vars = personalise(prepared, user?.first_name ?? null)
  const leave = emailLinkUrl(
    "unsubscribe",
    PREVIEW_UNSUBSCRIBE_TOKEN,
    brand.storefrontUrl,
    undefined,
    locale
  )
  const rendered = renderCampaign("email", vars, brand, leave)
  if (rendered.channel !== "email") {
    throw new Error("campaigns: an e-mail rendered as a text")
  }
  return {
    subject: rendered.email.subject,
    preheader: vars.preheader,
    html: rendered.email.html,
    text: rendered.email.text,
    bytes: prepared.design?.bytes ?? Buffer.byteLength(rendered.email.html, "utf8"),
    clipped: prepared.design?.clipped ?? false,
  }
}
