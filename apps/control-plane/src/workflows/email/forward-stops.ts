import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { forwardingSetup, forwardingTenantName } from "../../lib/email-forwarding/env"
import { detachFromForwardingTenant } from "../../lib/email-forwarding/ses-tenant"
import { saveForwardingSetting } from "../../lib/email-forwarding/store"
import type { ForwardStopDeps } from "../../lib/email-forwarding/stops"
import { addressHash } from "../../lib/email-forwarding/targets"
import { withMailDomainLock } from "../../lib/mailbox/lock"
import { CP_AUDIT_MODULE } from "../../modules/cp-audit"
import type CpAuditModuleService from "../../modules/cp-audit/service"
import { emailSendingIn } from "../modules"
import { forwardingTenantOf } from "./forwarding-tenant"

type Container = Pick<MedusaContainer, "resolve">

/** Counts are never capped here: the limit is `FORWARD_AUTO_OFF_AT`, read after. */
const UNCAPPED = 1_000_000

/**
 * `lib/email-forwarding/stops.ts` against our records (PR #582 review
 * O-1, O-2). Turning off runs under the shop's mail-domain lock (as the
 * panel's changes, review D-2), takes the identity off the forwarding
 * tenant (best effort: a failure keeps `ses_tenant_name`, so turning off
 * again or the teardown finishes it) and leaves an audit row and an error
 * log naming the shop and the reason, never an address.
 */
export function forwardStopDepsIn(container: Container): ForwardStopDeps {
  const module = emailSendingIn(container)
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  return {
    stopTarget: async (tenantId, address, reason) => {
      const [target] = await module.listEmailForwardTargets(
        { tenant_id: tenantId, address_hash: addressHash(address.trim().toLowerCase()) },
        { take: 1 }
      )
      if (!target) {
        return false
      }
      await module.updateEmailForwardTargets({
        id: target.id,
        status: "pending",
        stopped_reason: reason,
        stopped_at: new Date(),
        code_hash: null,
        code_expires_at: null,
        // A new code may go at once (the address's daily code cap still holds)
        code_sent_at: null,
        code_attempts: 0,
      })
      logger.warn(
        `cp.email_forward_target_stopped ${JSON.stringify({ tenant_id: tenantId, reason })}`
      )
      return true
    },
    countToday: async (tenantId, scope, day) =>
      (await module.takeForwardCount({ tenantId, scope, day }, UNCAPPED)) ?? UNCAPPED,
    turnOff: (tenantId, reason) =>
      withMailDomainLock(container, tenantId, async () => {
        const [row] = await module.listEmailForwardings({ tenant_id: tenantId }, { take: 1 })
        if (!row?.enabled) {
          return false
        }
        let linked: string | null = row.ses_tenant_name ?? forwardingTenantName()
        const [sender] = await module.listEmailSenders({ tenant_id: tenantId }, { take: 1 })
        const setup = forwardingSetup()
        if (setup && sender) {
          try {
            await detachFromForwardingTenant(forwardingTenantOf(setup, linked), sender.domain)
            linked = null
          } catch {
            // Kept: turning off again, or the teardown, takes it off
          }
        }
        await saveForwardingSetting(container, tenantId, {
          enabled: false,
          auto_off_reason: reason,
          auto_off_at: new Date(),
          ses_tenant_name: linked,
        })
        logger.error(
          `cp.email_forwarding_auto_off ${JSON.stringify({ tenant_id: tenantId, reason })}`
        )
        await container
          .resolve<CpAuditModuleService>(CP_AUDIT_MODULE)
          .record({
            kind: "system",
            action: "email_forwarding.auto_off",
            actor_type: "system",
            resource_type: "tenant",
            resource_id: tenantId,
            changes: { enabled: false, reason },
          })
          .catch(() => undefined)
        return true
      }),
  }
}
