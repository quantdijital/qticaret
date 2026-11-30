import type { MedusaContainer } from "@medusajs/framework/types"
import { contentIn, contentLocaleFor } from "../../lib/campaigns/languages"
import type { LanguagedCampaign } from "../../lib/campaigns/languages"
import type { MessageLocale } from "../../lib/errors/messages"
import {
  DEFAULT_MESSAGE_LOCALE,
  isMessageLocale,
  withMessageLocale,
} from "../../lib/messaging/locale"
import { prepareCampaign } from "./prepare"
import type { CampaignContent, PreparedCampaign } from "./prepare"

type Campaign = CampaignContent & LanguagedCampaign

/**
 * The language a recipient's message is written to (docs/27 M3): their
 * row's, fixed when the campaign first sent; a text goes in Turkish.
 */
export const sendLocaleOf = (
  campaign: { channel: "email" | "sms" },
  row: { locale?: string | null }
): MessageLocale =>
  campaign.channel === "sms" || !isMessageLocale(row.locale) ? DEFAULT_MESSAGE_LOCALE : row.locale

/**
 * The campaign prepared once per recipient language within a turn: its
 * content in the language the recipient gets (theirs, or the Turkish when
 * the campaign sends it to those it lacks), its footer and way out in
 * theirs. Null when the campaign has nothing for them.
 */
export function preparedPerLocale(
  container: MedusaContainer,
  campaign: Campaign
): (locale: MessageLocale) => Promise<PreparedCampaign | null> {
  const made = new Map<MessageLocale, Promise<PreparedCampaign | null>>()
  return (locale) => {
    let one = made.get(locale)
    if (!one) {
      const content = contentLocaleFor(campaign, locale)
      one =
        content === null
          ? Promise.resolve(null)
          : withMessageLocale(locale, () =>
              prepareCampaign(container, contentIn(campaign, content))
            )
      made.set(locale, one)
    }
    return one
  }
}
