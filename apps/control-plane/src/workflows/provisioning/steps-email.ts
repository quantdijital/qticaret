import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { emailRelaySetup } from "../../lib/email-relay/env"
import { forwardingTenantName } from "../../lib/email-forwarding/env"
import { forgetForwarding } from "../../lib/email-forwarding/forget"
import { retireSender } from "../../lib/email-relay/retire"
import { ProvisioningError } from "../../lib/provisioning/provisioner"
import { emailSendingIn, tenantsIn } from "../modules"
import { provisionStep } from "./step"

const ids = (rows: { id: string }[]) => rows.map((row) => row.id)

/**
 * "Kurulumu kaldır" and "Kalıcı sil" (F16.11, docs/27 M1): the shop's SES
 * sender taken down (`retireSender`: associations, identity, tenant) and
 * then our record of it, its suppressed hashes and its messages' ids,
 * and its forwarding (PR #582 review O-3, KVKK: the setting, the sealed
 * targets, the routes, the forwarded ids and the day counters).
 * Best effort: a teardown that fails half way keeps the record, warns and
 * lets the run go on (the shop's data still goes); the same run again
 * finishes it, every SES delete taking "not found" as done.
 */
export const removeEmailStep = provisionStep("remove_email", async (input, container) => {
  const id = input.tenant_id
  const { status } = await tenantsIn(container).tenantOf(id)
  if (status !== "provisioning" && status !== "closed") {
    throw new ProvisioningError("provisioning.tenant_status")
  }
  const sending = emailSendingIn(container)
  const [row] = await sending.listEmailSenders({ tenant_id: id }, { take: 1 })
  const [forwarding] = await sending.listEmailForwardings({ tenant_id: id }, { take: 1 })
  const setup = emailRelaySetup()
  const outcome = await retireSender({
    ses: setup ? { api: setup.ses, account: setup.account } : null,
    sender: row ? { domain: row.domain, sesTenantName: row.ses_tenant_name } : null,
    // Its identity off the forwarding tenant first (docs/27 M6 O5); the one it went to (review D-4)
    forwardingTenant: forwarding?.ses_tenant_name ?? forwardingTenantName(),
    forget: async () => {
      const [suppressions, messages] = await Promise.all([
        sending.listEmailSuppressions({ tenant_id: id }, { select: ["id"] }),
        sending.listEmailRelayMessages({ tenant_id: id }, { select: ["id"] }),
      ])
      await sending.deleteEmailSuppressions(ids(suppressions))
      await sending.deleteEmailRelayMessages(ids(messages))
      await forgetForwarding(sending, id)
      await sending.deleteEmailSenders(row ? [row.id] : [])
    },
  })
  if (outcome.kind === "none") {
    // No sender (none was ever made, or a run before went this far): its forwarding goes still
    await forgetForwarding(sending, id)
    return { status: "skipped", created: false, output: { email_sender: false } }
  }
  if (outcome.kind === "kept") {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .error(
        `cp.email_sender_teardown_failed ${JSON.stringify({ tenant_id: id, steps: outcome.failed })}`
      )
    return {
      status: "succeeded",
      created: false,
      output: { email_sender: true },
      warning: "provisioning.email_sender_kept",
    }
  }
  return { status: "succeeded", created: false, output: { email_sender: false } }
})
