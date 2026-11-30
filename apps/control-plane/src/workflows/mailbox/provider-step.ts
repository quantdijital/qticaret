import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { MAILBOX_HARD_MAX } from "@qticaret/types/control-plane"
import type { MailboxMxState, MailboxRefusal } from "@qticaret/types/control-plane"
import { mailboxSetup } from "../../lib/mailbox/env"
import { takeBackFailedMake } from "../../lib/mailbox/leftovers"
import type { MailboxPlan } from "../../lib/mailbox/manage"
import { providerCodeOf } from "../../lib/mailbox/provider"
import type { MailboxProvider } from "../../lib/mailbox/provider"
import { openPassword } from "../../lib/mailbox/secret"

/**
 * The provider's call of one mailbox change (docs/27 M7), between the
 * reserve and the settle of `change.ts`. Its compensation takes a domain
 * or a mailbox back again. A make that fails is taken back here before
 * its error goes on (security review O1, `takeBackFailedMake`); turning
 * mailboxes off first deletes every mailbox the provider still holds on
 * the domain (we have no row for any of them by then: leftovers of a
 * failed make), so the domain is let go and no mailbox outlives it.
 */

export interface Prepared {
  tenantId: string
  plan: MailboxPlan
  mx: MailboxMxState | null
}

export interface Reserved {
  refusal: MailboxRefusal | null
  accountId: string | null
  domainRowId: string | null
}

export type ProviderUndo =
  | { kind: "none" }
  | { kind: "remove_domain"; domain: string }
  | { kind: "add_domain"; domain: string }
  | { kind: "remove_mailbox"; address: string }

/** Every mailbox the provider holds on the domain deleted (review O1). */
export async function emptyDomain(provider: MailboxProvider, domain: string): Promise<void> {
  for (const address of await provider.listMailboxes(domain)) {
    await provider.deleteMailbox(address)
  }
}

const none = () => new StepResponse<undefined, ProviderUndo>(undefined, { kind: "none" })

export const providerStep = createStep(
  "cp-mailbox-provider",
  async (
    input: { prepared: Prepared; reserved: Reserved; sealed: string | null },
    { container }
  ) => {
    const setup = mailboxSetup()
    const { plan, tenantId } = input.prepared
    const sealed = input.sealed
    if (!setup || input.reserved.refusal) {
      return none()
    }
    const provider = setup.provider
    const limits = { quotaMb: setup.quotaMb, sendsPerHour: setup.sendsPerHour }
    switch (plan.kind) {
      case "enable":
        await provider.addDomain({ domain: plan.domain, maxMailboxes: MAILBOX_HARD_MAX, ...limits })
        return new StepResponse<undefined, ProviderUndo>(undefined, {
          kind: "remove_domain",
          domain: plan.domain,
        })
      case "disable":
        await emptyDomain(provider, plan.domain)
        await provider.removeDomain(plan.domain)
        return new StepResponse<undefined, ProviderUndo>(undefined, {
          kind: "add_domain",
          domain: plan.domain,
        })
      case "create": {
        const address = `${plan.localPart}@${plan.domain}`
        if (!sealed) {
          throw new Error("cp.mailbox_password_missing")
        }
        const password = await openPassword(tenantId, plan.localPart, sealed)
        try {
          await provider.createMailbox({
            localPart: plan.localPart,
            domain: plan.domain,
            name: plan.name,
            password,
            ...limits,
          })
        } catch (error) {
          if (input.reserved.accountId) {
            await takeBackFailedMake(
              container,
              provider,
              { id: input.reserved.accountId, address },
              providerCodeOf(error)
            )
          }
          throw error
        }
        return new StepResponse<undefined, ProviderUndo>(undefined, {
          kind: "remove_mailbox",
          address,
        })
      }
      case "reset_password": {
        if (!sealed) {
          throw new Error("cp.mailbox_password_missing")
        }
        await provider.setPassword(
          plan.address,
          await openPassword(tenantId, plan.accountId, sealed)
        )
        return none()
      }
      case "delete":
        await provider.deleteMailbox(plan.address)
        return none()
      // Ours alone (the MX read, a request) or nothing to do
      case "check":
      case "order":
      case "nothing":
      case "refused":
        return none()
    }
  },
  async (undo) => {
    const setup = mailboxSetup()
    if (!setup || !undo) {
      return
    }
    const limits = { quotaMb: setup.quotaMb, sendsPerHour: setup.sendsPerHour }
    if (undo.kind === "remove_domain") {
      await setup.provider.removeDomain(undo.domain)
    } else if (undo.kind === "add_domain") {
      await setup.provider.addDomain({
        domain: undo.domain,
        maxMailboxes: MAILBOX_HARD_MAX,
        ...limits,
      })
    } else if (undo.kind === "remove_mailbox") {
      await setup.provider.deleteMailbox(undo.address)
    }
  }
)
