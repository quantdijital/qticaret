import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MailboxAction, MailboxRefusal } from "@qticaret/types/control-plane"
import { mailboxChangeWorkflow } from "../../workflows/mailbox/change"
import { tenantsIn } from "../../workflows/modules"
import { RELAY_SERVES } from "../email-relay/relay"
import { withMailDomainLock } from "./lock"
import { generatePassword } from "./password"
import { providerCodeOf } from "./provider"
import type { MailboxProviderErrorCode } from "./provider"
import { sealPassword } from "./secret"

type Container = Pick<MedusaContainer, "resolve">

export type MailboxChangeOutcome =
  { kind: "refused"; reason: MailboxRefusal } | { kind: "done"; passwordOnce: string | null }

/** A provider's failure as the shop's panel hears it. */
export const REFUSAL_OF_PROVIDER: Readonly<Record<MailboxProviderErrorCode, MailboxRefusal>> = {
  exists: "taken",
  not_found: "not_found",
  not_empty: "not_empty",
  weak_password: "weak_password",
  rejected: "provider_failed",
  unreachable: "provider_failed",
}

/**
 * One change, from the signed route (docs/27 M7). A new mailbox and a
 * password reset carry the owner's password or one made here at random
 * (answered once, `passwordOnce`); either is sealed before the workflow
 * sees it (`secret.ts`) and the plain one is held only by this call. A
 * failure is logged by its code and the shop's id, never with the
 * password, the address or the provider's words.
 */
export async function changeMailboxes(
  container: Container,
  tenantId: string,
  action: MailboxAction
): Promise<MailboxChangeOutcome> {
  // A suspended, closing or closed shop changes nothing (the relay's rule, docs/27 M1)
  const tenant = await tenantsIn(container)
    .tenantOf(tenantId)
    .catch(() => null)
  if (!tenant || !RELAY_SERVES.includes(tenant.status)) {
    return { kind: "refused", reason: "unavailable" }
  }
  let sealed: string | null = null
  let passwordOnce: string | null = null
  let passed: MailboxAction = action
  if (action.action === "create" || action.action === "reset_password") {
    const password = action.password ?? generatePassword()
    passwordOnce = action.password === null ? password : null
    const ref = action.action === "create" ? action.local_part : action.mailbox_id
    sealed = await sealPassword(tenantId, ref, password)
    passed = { ...action, password: null }
  }
  try {
    const run = () =>
      mailboxChangeWorkflow(container as MedusaContainer).run({
        input: { tenant_id: tenantId, action: passed, sealed_password: sealed },
      })
    // Review D6: turning mailboxes on waits for a forwarding change of the same shop
    const { result } =
      action.action === "enable" ? await withMailDomainLock(container, tenantId, run) : await run()
    return result.refusal
      ? { kind: "refused", reason: result.refusal }
      : { kind: "done", passwordOnce }
  } catch (error) {
    const code = providerCodeOf(error)
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(
      `cp.mailbox_change_failed ${JSON.stringify({
        tenant_id: tenantId,
        action: action.action,
        code: code ?? "error",
      })}`
    )
    return { kind: "refused", reason: code ? REFUSAL_OF_PROVIDER[code] : "unavailable" }
  }
}
