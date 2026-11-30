import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { MAILBOX_HARD_MAX } from "@qticaret/types/control-plane"
import type { MailboxSuspendReason } from "@qticaret/types/control-plane"
import { mailboxIn, tenantsIn } from "../../workflows/modules"
import { RELAY_SERVES } from "../email-relay/relay"
import { planAllowanceFit } from "./allowance"
import type { FitMove, FitRow } from "./allowance"
import { mailboxSetup } from "./env"
import type { MailboxSetup } from "./env"
import { mailboxAllowance } from "./quota"

type Container = Pick<MedusaContainer, "resolve">

export interface MailboxSyncResult {
  /** Mailboxes stopped (`suspended`) or let work again (`active`), or relabelled. */
  changed: number
  /** Ones the provider did not take: the next pass tries again. */
  failed: number
}

const NOTHING: MailboxSyncResult = { changed: 0, failed: 0 }

interface SyncRow extends FitRow {
  local_part: string
  domain: string
}

type Mailboxes = ReturnType<typeof mailboxIn>

/**
 * A shop's mailboxes kept in step with its status and its allowance.
 *
 * Allowance first (docs/27 M7 kalan 7, `allowance.ts`): the newest
 * mailboxes past it are stopped (`over_quota`), ones within it again work.
 * Then the status (security review O2): a shop we do not serve
 * (suspended, closing, closed: `RELAY_SERVES`, as the relay) has its
 * working mailboxes stopped at the provider (no login, no sending; mail is
 * still received) and their rows `suspended` for `tenant`; a shop served
 * again has only those back (kalan 8): a mailbox past the allowance or
 * one staff stopped stays stopped. Our row changes only once the provider
 * did. Called after a staff move of the status or of a request for more
 * mailboxes, and from the job (`jobs/mailbox-tenant-sync.ts`), which
 * catches every other path (billing, a terminal command, a failed call,
 * an owner's delete). The log names counts, never an address.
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
  const result = { ...NOTHING }
  const apply = async (row: SyncRow, active: boolean, reason: MailboxSuspendReason | null) => {
    if (row.status === (active ? "active" : "suspended")) {
      await mailboxes.updateMailboxAccounts({ id: row.id, suspended_reason: reason })
      result.changed += 1
      return
    }
    try {
      await setup.provider.setActive(`${row.local_part}@${row.domain}`, active)
    } catch {
      result.failed += 1
      return
    }
    await mailboxes.updateMailboxAccounts({
      id: row.id,
      status: active ? "active" : "suspended",
      suspended_reason: reason,
    })
    result.changed += 1
  }

  const all = await listRows(mailboxes, { tenant_id: tenantId })
  const byId = new Map(all.map((row) => [row.id, row]))
  const allowance = await mailboxAllowance(container, tenantId)
  for (const move of planAllowanceFit(all, allowance, serves)) {
    const row = byId.get(move.id)
    if (row) {
      await apply(row, move.kind === "open", reasonOf(move))
    }
  }

  const rows = await listRows(
    mailboxes,
    serves
      ? { tenant_id: tenantId, status: "suspended", suspended_reason: "tenant" }
      : { tenant_id: tenantId, status: "active" }
  )
  for (const row of rows) {
    await apply(row, serves, serves ? null : "tenant")
  }
  if (result.failed > 0) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .warn(
        `cp.mailbox_sync_failed ${JSON.stringify({ tenant_id: tenantId, failed: result.failed })}`
      )
  }
  return result
}

const reasonOf = (move: FitMove): MailboxSuspendReason | null =>
  move.kind === "open" ? null : move.kind === "suspend" ? "over_quota" : move.reason

async function listRows(
  mailboxes: Mailboxes,
  filter: Parameters<Mailboxes["listMailboxAccounts"]>[0]
): Promise<SyncRow[]> {
  const rows = await mailboxes.listMailboxAccounts(filter, {
    order: { created_at: "ASC" },
    take: MAILBOX_HARD_MAX + 50,
  })
  return rows
}

/**
 * After a staff decision on a request for more mailboxes: awaited (the
 * audit row says what changed), never fails the decision (null: the job
 * tries again).
 */
export async function syncMailboxesNow(
  container: Container,
  tenantId: string
): Promise<MailboxSyncResult | null> {
  return await syncMailboxesToTenant(container, tenantId).catch(() => null)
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
