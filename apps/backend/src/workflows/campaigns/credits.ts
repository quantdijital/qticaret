import type { MedusaContainer } from "@medusajs/framework/types"
import { creditFit } from "../../lib/campaigns/email-credits"
import type { CreditFit } from "../../lib/campaigns/email-credits"
import { emailCreditsStatus } from "../../lib/control-plane/email-credits"
import { emailTransport } from "../../lib/messaging/email"
import { shopSmtpAccount } from "../../lib/messaging/email/shop-transport"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Whether the relay meters this shop's marketing e-mail (docs/27 M2): it
 * sends through the relay and has no mail server of its own. Resend or
 * the shop's SMTP: the credits are information only.
 */
export async function marketingCreditsEnforced(container: Container): Promise<boolean> {
  if (await shopSmtpAccount(container)) {
    return false
  }
  return emailTransport()?.name === "relay"
}

/**
 * How `audience` e-mails fit the shop's marketing credits now; null when
 * they cannot be read. `fresh` asks the control plane past the kept answer.
 */
export async function campaignCreditFit(
  container: Container,
  audience: number,
  fresh = false
): Promise<CreditFit | null> {
  const [enforced, status] = await Promise.all([
    marketingCreditsEnforced(container),
    emailCreditsStatus({ fresh }),
  ])
  return creditFit(audience, status, enforced)
}
