import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { MAILBOX_HARD_MAX } from "@qticaret/types/control-plane"
import { mailboxIn, tenantsIn } from "../../workflows/modules"
import { RELAY_SERVES } from "../email-relay/relay"
import { mailboxSetup } from "./env"
import type { MailboxSetup } from "./env"

type Container = Pick<MedusaContainer, "resolve">

export interface MailboxSyncResult {
  /** Mailboxes stopped (`suspended`) or let work again (`active`). */
  changed: number
  /** Ones the provider did not take: the next pass tries again. */
  failed: number
}

const NOTHING: MailboxSyncResult = { changed: 0, failed: 0 }

/**
 * A shop's mailboxes kept in step with its status (security review O2): a
 * shop we do not serve (suspended, closing, closed: `RELAY_SERVES`, as the
 * relay) has its mailboxes stopped at the provider (no login, no sending;
 * mail is still received, kept for the shop's return or its retention)
 * and their rows `suspended`; a shop served again has them working. Our
 * row changes only once the provider did. Called after a staff move of the
 * status and from the job (`jobs/mailbox-tenant-sync.ts`), which catches
 * every other path (billing, a terminal command, a failed call). The log
 * names counts, never an address.
 */
export async function syncMailboxesToTenant(
  container: Container,
  tenantId: string,
  setup: MailboxSetup | null = mailboxSetup()
): Promise<MailboxSyncResult> {
  if (!setup) {
    return NOTHING
  }
  const tenant = await tenantsIn(container)
    .tenantOf(tenantId)
    .catch(() => null)
  if (!tenant) {
    return NOTHING
  }
  const serves = RELAY_SERVES.includes(tenant.status)
  const mailboxes = mailboxIn(container)
  const rows = await mailboxes.listMailboxAccounts(
    { tenant_id: tenantId, status: serves ? "suspended" : "active" },
    { take: MAILBOX_HARD_MAX + 50 }
  )
  let changed = 0
  let failed = 0
  for (const row of rows) {
    try {
      await setup.provider.setActive(`${row.local_part}@${row.domain}`, serves)
    } catch {
      failed += 1
      continue
    }
    await mailboxes.updateMailboxAccounts({ id: row.id, status: serves ? "active" : "suspended" })
    changed += 1
  }
  if (failed > 0) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .warn(`cp.mailbox_sync_failed ${JSON.stringify({ tenant_id: tenantId, failed })}`)
  }
  return { changed, failed }
}

/** After a staff move: never fails the move (the job tries again). */
export function syncMailboxesSoon(container: Container, tenantId: string): void {
  void syncMailboxesToTenant(container, tenantId).catch(() => undefined)
}

/** Every shop with mailboxes, one pass (the job). */
export async function syncAllMailboxes(
  container: Container,
  setup: MailboxSetup | null = mailboxSetup()
): Promise<MailboxSyncResult> {
  if (!setup) {
    return NOTHING
  }
  const total = { ...NOTHING }
  for (const tenantId of await mailboxIn(container).tenantsWithMailboxes(1000)) {
    const one = await syncMailboxesToTenant(container, tenantId, setup)
    total.changed += one.changed
    total.failed += one.failed
  }
  return total
}
