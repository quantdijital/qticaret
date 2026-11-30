import type { MedusaContainer } from "@medusajs/framework/types"
import { UNSUBSCRIBE_SLOT } from "../../lib/email-design/slots"
import { renderDesign } from "../../lib/email-design/render"
import type { RenderedDesign } from "../../lib/email-design/render"
import { resolveDesign } from "../../lib/email-design/resolve"
import { ensureFooter } from "../../lib/email-design/schema"
import type { EmailDesign } from "../../lib/email-design/schema"
import { currentMessageLocale } from "../../lib/messaging/locale"
import type { Brand } from "../../lib/messaging/templates"
import { messageText } from "../../lib/messaging/texts"
import type { LegalSettings } from "../../modules/platform-settings/sections"
import { designLookups, emailBrandRead } from "../email-design/records"

/**
 * A campaign's block e-mail (docs/27 M3), compiled once for everyone it
 * goes to: MJML is asynchronous and a message template is not, so the
 * HTML is made here, in `prepareCampaign`, with two slots a recipient's
 * own values take at send time: the way out (`UNSUBSCRIBE_SLOT`, its
 * address per recipient) and `{ad}` (their first name, `personalise`).
 */

export interface DesignInput {
  subject: string
  preheader: string
  link: (href: string) => string | null
  fill: (text: string) => string
  brand: Brand
  legal: LegalSettings
  legalLine: string | null
}

export async function prepareDesign(
  container: MedusaContainer,
  doc: EmailDesign,
  input: DesignInput
): Promise<RenderedDesign> {
  // A stored document always ends in its footer; one written before the rule gets it here
  const whole = ensureFooter(doc)
  const [lookups, brand] = await Promise.all([
    designLookups(container, whole, input),
    emailBrandRead(container, input.brand),
  ])
  return renderDesign({
    subject: input.subject,
    preheader: input.preheader,
    lang: currentMessageLocale(),
    brand,
    blocks: resolveDesign(whole, lookups),
    footer: {
      lines: [
        messageText("footer.commercial", {
          shop: input.brand.shopName,
          contact: input.brand.contactEmail ?? input.brand.shopName,
        }),
        ...(input.legalLine ? [input.legalLine] : []),
      ],
      unsubscribe: { label: messageText("footer.unsubscribe"), url: UNSUBSCRIBE_SLOT },
    },
  })
}
