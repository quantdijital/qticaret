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
 */

interface Linkable {
  domain: string
  plan: ForwardingPlan
}

type Undo = { domain: string; attach: boolean } | null

export const forwardingTenantOf = (setup: ForwardingSetup): ForwardingTenant => ({
  ses: setup.relay.ses,
  account: setup.relay.account,
  tenantName: setup.tenantName,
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
      const link = forwardingTenantOf(setup)
      if (plan.enabled) {
        const made = await attachToForwardingTenant(link, domain)
        return { output: prepared, undo: made ? { domain, attach: false } : null }
      }
      await detachFromForwardingTenant(link, domain)
      return { output: prepared, undo: { domain, attach: true } }
    },
    async (undo) => {
      const setup = forwardingSetup()
      if (!undo || !setup) {
        return
      }
      const link = forwardingTenantOf(setup)
      await (undo.attach
        ? attachToForwardingTenant(link, undo.domain)
        : detachFromForwardingTenant(link, undo.domain))
    }
  )
}
