import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { mailboxSetup } from "../../lib/mailbox/env"
import { ProvisioningError } from "../../lib/provisioning/provisioner"
import { mailboxIn, tenantsIn } from "../modules"
import { provisionStep } from "./step"

const ids = (rows: { id: string }[]) => rows.map((row) => row.id)

/**
 * "Kurulumu kaldır" and "Kalıcı sil" (F16.11, docs/27 M7, KVKK): the
 * shop's mailboxes deleted at the provider with all their mail, then its
 * domain, then our rows (the addresses) and its requests. As the sender's
 * teardown (`steps-email.ts`, adr/0090): only here, never at a closing (a
 * reopened shop keeps its mail through its retention window); best
 * effort, a provider that fails half way keeps our rows, warns and lets
 * the run go on; the same run again finishes it (every remove takes "not
 * found" as done). The log names steps and counts, never an address.
 */
export const removeMailboxesStep = provisionStep("remove_mailboxes", async (input, container) => {
  const id = input.tenant_id
  const { status } = await tenantsIn(container).tenantOf(id)
  if (status !== "provisioning" && status !== "closed") {
    throw new ProvisioningError("provisioning.tenant_status")
  }
  const mailboxes = mailboxIn(container)
  const [domains, accounts, orders] = await Promise.all([
    mailboxes.listMailboxDomains({ tenant_id: id }),
    mailboxes.listMailboxAccounts({ tenant_id: id }),
    mailboxes.listMailboxOrders({ tenant_id: id }, { select: ["id"] }),
  ])
  if (domains.length === 0 && accounts.length === 0 && orders.length === 0) {
    return { status: "skipped", created: false, output: { mailboxes: 0 } }
  }
  const setup = mailboxSetup()
  const failed: string[] = []
  if (domains.length + accounts.length > 0 && !setup) {
    failed.push("provider_off")
  }
  if (setup) {
    for (const account of accounts) {
      try {
        await setup.provider.deleteMailbox(`${account.local_part}@${account.domain}`)
        await mailboxes.deleteMailboxAccounts(account.id)
      } catch {
        failed.push("delete_mailbox")
      }
    }
    if (!failed.includes("delete_mailbox")) {
      for (const domain of domains) {
        try {
          await setup.provider.removeDomain(domain.domain)
          await mailboxes.deleteMailboxDomains(domain.id)
        } catch {
          failed.push("remove_domain")
        }
      }
    }
  }
  if (failed.length > 0) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .error(
        `cp.mailbox_teardown_failed ${JSON.stringify({ tenant_id: id, steps: [...new Set(failed)] })}`
      )
    return {
      status: "succeeded",
      created: false,
      output: { mailboxes: accounts.length },
      warning: "provisioning.mailboxes_kept",
    }
  }
  await mailboxes.deleteMailboxOrders(ids(orders))
  return { status: "succeeded", created: false, output: { mailboxes: 0 } }
})
