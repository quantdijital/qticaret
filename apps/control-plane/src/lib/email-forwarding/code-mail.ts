import { EMAIL_FORWARD_FROM_LOCAL } from "@qticaret/types/control-plane"
import type { SesSendInput } from "../email-relay/ses-api"
import { mailbox } from "../email-relay/mailbox"
import { escapeHtml } from "../mail/invite"
import { format } from "../mail/messages"

/**
 * The code e-mail a new forwarding target receives (docs/27 M6): sent by
 * the shop's own domain (`yonlendirme@<domain>`, DKIM) under its SES
 * tenant and the forwarding configuration set. It says which shop asks and
 * that nothing is forwarded until the code is typed in the shop's panel.
 */
export function codeEmail(input: {
  tenantName: string
  configurationSet: string
  tenantId: string
  shopName: string
  domain: string
  to: string
  code: string
}): SesSendInput {
  const values = { shop: input.shopName, domain: input.domain, code: input.code }
  const lines = [
    format("forward_code.intro", values),
    format("forward_code.action", values),
    format("forward_code.expiry"),
    format("forward_code.ignore"),
  ]
  return {
    tenantName: input.tenantName,
    configurationSet: input.configurationSet,
    from: mailbox({ email: `${EMAIL_FORWARD_FROM_LOCAL}@${input.domain}`, name: input.shopName }),
    to: input.to,
    replyTo: null,
    subject: format("forward_code.subject", values).replace(/[\r\n]+/g, " "),
    html: lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n"),
    text: lines.join("\n\n"),
    headers: [],
    tags: { shop_id: input.tenantId, stream: "forwarding", template: "forward_code" },
  }
}
