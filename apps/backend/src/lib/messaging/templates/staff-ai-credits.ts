import { messageText } from "../texts"
import { renderEmail } from "./layout"
import type { MessageTemplate } from "./types"

/**
 * The platform's AI credits low, or gone ("Kredi azalınca haber ver"), to
 * each owner's own login beside the bell: once per crossing per period.
 * Counts only: credits left and the threshold.
 */
export interface StaffAiCreditsVars {
  level: "low" | "empty"
  /** Credits left ("42"). */
  left: string
  threshold: string
}

export const staffAiCredits: MessageTemplate<StaffAiCreditsVars> = {
  name: "staff.ai_credits",
  kind: "transactional",
  channels: ["email"],
  retry: true,
  email: (vars, brand) => {
    const values = { ...vars, shop: brand.shopName }
    return renderEmail(brand, {
      subject: messageText(`staff_ai_credits.${vars.level}.subject`, values),
      preheader: messageText(`staff_ai_credits.${vars.level}.intro`, values),
      heading: messageText(`staff_ai_credits.${vars.level}.heading`),
      blocks: [
        { kind: "paragraph", text: messageText(`staff_ai_credits.${vars.level}.intro`, values) },
        { kind: "note", text: messageText("staff_ai_credits.where") },
      ],
      // Turned off where it is set, not under Bildirimler as the other staff mails
      footer: messageText("staff_ai_credits.footer", { shop: brand.shopName }),
    })
  },
  sample: { level: "low", left: "42", threshold: "100" },
}
