import { messageText } from "../texts"
import { renderEmail } from "./layout"
import type { MessageTemplate } from "./types"

/**
 * The platform's support answered one of the shop's requests (adr/0061 Ek
 * "Destek talepleri"), to each owner's own login beside the bell: which
 * request, and where to read it. The answer itself stays in the panel: the
 * mail carries no words of it.
 */
export interface StaffSupportReplyVars {
  /** The request's running number ("12"). */
  number: string
  subject: string
}

export const staffSupportReply: MessageTemplate<StaffSupportReplyVars> = {
  name: "staff.support_reply",
  kind: "transactional",
  channels: ["email"],
  retry: true,
  email: (vars, brand) =>
    renderEmail(brand, {
      subject: messageText("staff_support_reply.subject", { ...vars }),
      preheader: messageText("staff_support_reply.intro", { ...vars, shop: brand.shopName }),
      heading: messageText("staff_support_reply.heading"),
      blocks: [
        {
          kind: "paragraph",
          text: messageText("staff_support_reply.intro", { ...vars, shop: brand.shopName }),
        },
        { kind: "note", text: messageText("staff_support_reply.where") },
      ],
      footer: messageText("footer.staff", { shop: brand.shopName }),
    }),
  sample: { number: "12", subject: "Kargo etiketi basılmıyor" },
}
