import { configurationSetArn, identityArn } from "../email-relay/ses-api"
import type { SesAccount, SesApi } from "../email-relay/ses-api"

/**
 * The platform's forwarding tenant at SES (docs/27 M6, review O5; adr/0090
 * Ek). Forwards and target code e-mails go out from one shared SES tenant,
 * never the shop's own: someone else's spam its owner marks as spam must
 * not count against the tenant its order e-mails go from. SES lets a
 * resource be associated with more than one tenant and checks, at each
 * send, that the tenant may use the identity and the configuration set,
 * so the shop's domain identity is associated with this tenant too while
 * it forwards. The configuration set is shared by every shop: associated
 * once, never taken off for one shop.
 */

export interface ForwardingTenant {
  ses: SesApi
  account: SesAccount
  tenantName: string
  configurationSet: string
}

/**
 * The tenant, the configuration set and the shop's identity in place,
 * each made only when missing. True when this call associated the
 * identity (so an undo takes it off again), false when it already was.
 */
export async function attachToForwardingTenant(
  link: ForwardingTenant,
  domain: string
): Promise<boolean> {
  await link.ses.ensureTenant(link.tenantName)
  await link.ses.ensureAssociated(
    link.tenantName,
    configurationSetArn(link.account, link.configurationSet)
  )
  return link.ses.ensureAssociated(link.tenantName, identityArn(link.account, domain))
}

/** The shop's identity taken off the forwarding tenant ("not found" is done). */
export async function detachFromForwardingTenant(
  link: ForwardingTenant,
  domain: string
): Promise<void> {
  await link.ses.disassociate(link.tenantName, identityArn(link.account, domain))
}
