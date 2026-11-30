import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { MAILBOX_HARD_MAX } from "@qticaret/types/control-plane"
import { mailboxSetup } from "../../lib/mailbox/env"
import type { MailboxProvider } from "../../lib/mailbox/provider"
import { ProvisioningError } from "../../lib/provisioning/provisioner"
import { mailboxIn, tenantsIn } from "../modules"
import { provisionStep } from "./step"

const ids = (rows: { id: string }[]) => rows.map((row) => row.id)
// Our rows are at most the hard ceiling; the margin takes leftovers too
const TAKE = MAILBOX_HARD_MAX + 50

const addressOf = (row: { local_part: string; domain: string }) =>
  `${row.local_part}@${row.domain}`.toLowerCase()

/**
 * Every mailbox to delete at the provider: what the provider holds on each
 * domain (review O1: a failed make may have left one we have no row for)
 * and our rows. A provider that cannot list leaves our rows only, and the
 * step reports a failure (the run again finishes it).
 */
async function addressesToDelete(
  provider: MailboxProvider,
  domains: readonly string[],
  rows: readonly { local_part: string; domain: string }[],
  failed: string[]
): Promise<Set<string>> {
  const addresses = new Set(rows.map(addressOf))
  for (const domain of domains) {
    try {
      for (const address of await provider.listMailboxes(domain)) {
        addresses.add(address)
      }
    } catch {
      failed.push("list_mailboxes")
    }
  }
  return addresses
}

/**
 * "Kurulumu kaldır" and "Kalıcı sil" (F16.11, docs/27 M7, KVKK): the
 * shop's mailboxes deleted at the provider with all their mail (every one
 * the provider holds on its domain, not only those we have rows for), then
 * its domain, then our rows (the addresses) and its requests. As the
 * sender's teardown (`steps-email.ts`, adr/0090): only here, never at a
 * closing (a reopened shop keeps its mail through its retention window;
 * the closed shop's mailboxes are suspended meanwhile, `tenant-sync.ts`);
 * best effort, a provider that fails half way keeps our rows, warns and
 * lets the run go on; the same run again finishes it (every remove takes
 * "not found" as done). The log names steps and counts, never an address.
 */
export const removeMailboxesStep = provisionStep("remove_mailboxes", async (input, container) => {
  const id = input.tenant_id
  const { status } = await tenantsIn(container).tenantOf(id)
  if (status !== "provisioning" && status !== "closed") {
    throw new ProvisioningError("provisioning.tenant_status")
  }
  const mailboxes = mailboxIn(container)
  const [domains, accounts, orders] = await Promise.all([
    mailboxes.listMailboxDomains({ tenant_id: id }, { take: TAKE }),
    mailboxes.listMailboxAccounts({ tenant_id: id }, { take: TAKE }),
    mailboxes.listMailboxOrders({ tenant_id: id }, { select: ["id"], take: TAKE }),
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
    const provider = setup.provider
    const domainNames = [...new Set([...domains, ...accounts].map((row) => row.domain))]
    const addresses = await addressesToDelete(provider, domainNames, accounts, failed)
    const deleted = new Set<string>()
    for (const address of addresses) {
      try {
        await provider.deleteMailbox(address)
        deleted.add(address)
      } catch {
        failed.push("delete_mailbox")
      }
    }
    const gone = accounts.filter((account) => deleted.has(addressOf(account)))
    if (gone.length > 0) {
      await mailboxes.deleteMailboxAccounts(ids(gone))
    }
    if (failed.length === 0) {
      for (const domain of domains) {
        try {
          await provider.removeDomain(domain.domain)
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
