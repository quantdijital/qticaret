import { forwardingSetup } from "../../lib/email-forwarding/env"
import type { ForwardingSetup } from "../../lib/email-forwarding/env"
import type { ForwardingPlan } from "../../lib/email-forwarding/manage"
import {
  attachToForwardingTenant,
  detachFromForwardingTenant,
} from "../../lib/email-forwarding/ses-tenant"
import type { ForwardingTenant } from "../../lib/email-forwarding/ses-tenant"
import { undoableStep } from "../undoable"

/**
 * docs/27 M6 O5: turning forwarding on associates the shop's domain
 * identity with the platform's forwarding tenant (made when missing, with
 * the shared `forwarding` configuration set); turning it off takes the
 * identity off again. Both come before the setting is saved and are undone
 * when saving fails: an association this run made goes, one it removed
 * comes back. Any other change passes through untouched.
 *
 * PR #582 review D-4: the tenant the identity went to is saved on the
 * setting row (`ses_tenant_name`, by the apply step); turning off and the
 * teardown take the identity off that one, so a renamed
 * `SES_FORWARDING_TENANT` leaves no association behind. Turning on under
 * a new name takes it off the old one first.
 */

interface Linkable {
  domain: string
  plan: ForwardingPlan
  /** The tenant the setting row says the identity is associated with (null: none saved). */
  linkedTenant: string | null
}

type Undo = { domain: string; tenantName: string; attach: boolean } | null

export const forwardingTenantOf = (
  setup: ForwardingSetup,
  tenantName: string = setup.tenantName
): ForwardingTenant => ({
  ses: setup.relay.ses,
  account: setup.relay.account,
  tenantName,
  configurationSet: setup.configurationSet,
})

export function forwardingTenantStep<T extends Linkable>(name: string) {
  return undoableStep<T, T, Undo>(
    name,
    async (prepared) => {
      const setup = forwardingSetup()
      const { plan, domain } = prepared
      if (plan.kind !== "set" || !setup || domain === "") {
        return { output: prepared, undo: null }
      }
      if (plan.enabled) {
        const stale = prepared.linkedTenant
        if (stale && stale !== setup.tenantName) {
          await detachFromForwardingTenant(forwardingTenantOf(setup, stale), domain)
        }
        const made = await attachToForwardingTenant(forwardingTenantOf(setup), domain)
        return {
          output: prepared,
          undo: made ? { domain, tenantName: setup.tenantName, attach: false } : null,
        }
      }
      const tenantName = prepared.linkedTenant ?? setup.tenantName
      await detachFromForwardingTenant(forwardingTenantOf(setup, tenantName), domain)
      return { output: prepared, undo: { domain, tenantName, attach: true } }
    },
    async (undo) => {
      const setup = forwardingSetup()
      if (!undo || !setup) {
        return
      }
      const link = forwardingTenantOf(setup, undo.tenantName)
      await (undo.attach
        ? attachToForwardingTenant(link, undo.domain)
        : detachFromForwardingTenant(link, undo.domain))
    }
  )
}
