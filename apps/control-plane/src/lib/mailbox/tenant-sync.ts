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
import { withMailboxSyncLock } from "./lock"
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

export interface SyncOptions {
  /**
   * The job's pass (PR #582 review O-4): every suspended mailbox not moved
   * now is stopped at the provider again, so one the provider still has
   * on (a call that timed out after it took effect, a hand edit) does not
   * stay open while our row says suspended.
   */
  reassert?: boolean
  /** Why it runs, for the log (review D-5). */
  cause?: "job" | "staff"
}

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
 *
 * PR #582 review O-4: one fit per shop at a time (`withMailboxSyncLock`),
 * and a row is written only while it still has the status read (an
 * owner's delete or a make in between leaves it alone). D-5: a fit that
 * changed something logs the shop, the counts and the cause.
 */
export async function syncMailboxesToTenant(
  container: Container,
  tenantId: string,
  setup: MailboxSetup | null = mailboxSetup(),
  options: SyncOptions = {}
): Promise<MailboxSyncResult> {
  if (!setup) {
    return NOTHING
  }
  return await withMailboxSyncLock(container, tenantId, () =>
    fitMailboxes(container, tenantId, setup, options)
  )
}

async function fitMailboxes(
  container: Container,
  tenantId: string,
  setup: MailboxSetup,
  options: SyncOptions
): Promise<MailboxSyncResult> {
  const tenant = await tenantsIn(container)
    .tenantOf(tenantId)
    .catch(() => null)
  if (!tenant) {
    return NOTHING
  }
  const serves = RELAY_SERVES.includes(tenant.status)
  const mailboxes = mailboxIn(container)
  const result = { ...NOTHING }
  const counts = { opened: 0, suspended: 0, relabelled: 0, reasserted: 0, raced: 0 }
  const moved = new Set<string>()
  const write = async (
    row: SyncRow,
    data: { status?: "active" | "suspended"; suspended_reason: MailboxSuspendReason | null }
  ): Promise<boolean> => {
    const updated = await mailboxes.updateMailboxAccounts({
      selector: { id: row.id, status: row.status },
      data,
    })
    if (updated.length === 0) {
      counts.raced += 1
      return false
    }
    return true
  }
  const apply = async (row: SyncRow, active: boolean, reason: MailboxSuspendReason | null) => {
    moved.add(row.id)
    if (row.status === (active ? "active" : "suspended")) {
      if (await write(row, { suspended_reason: reason })) {
        counts.relabelled += 1
        result.changed += 1
      }
      return
    }
    try {
      await setup.provider.setActive(`${row.local_part}@${row.domain}`, active)
    } catch {
      result.failed += 1
      return
    }
    if (await write(row, { status: active ? "active" : "suspended", suspended_reason: reason })) {
      counts[active ? "opened" : "suspended"] += 1
      result.changed += 1
    }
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
  if (options.reassert) {
    for (const row of await listRows(mailboxes, { tenant_id: tenantId, status: "suspended" })) {
      if (moved.has(row.id)) {
        continue
      }
      try {
        await setup.provider.setActive(`${row.local_part}@${row.domain}`, false)
        counts.reasserted += 1
      } catch {
        result.failed += 1
      }
    }
  }
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (result.changed > 0 || counts.raced > 0) {
    logger.info(
      `cp.mailbox_sync_changed ${JSON.stringify({
        tenant_id: tenantId,
        cause: options.cause ?? "staff",
        serves,
        allowance,
        opened: counts.opened,
        suspended: counts.suspended,
        relabelled: counts.relabelled,
        raced: counts.raced,
      })}`
    )
  }
  if (result.failed > 0) {
    logger.warn(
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

/** Every shop with mailboxes, one pass (the job): suspended ones stopped again at the provider. */
export async function syncAllMailboxes(
  container: Container,
  setup: MailboxSetup | null = mailboxSetup()
): Promise<MailboxSyncResult> {
  if (!setup) {
    return NOTHING
  }
  const total = { ...NOTHING }
  for (const tenantId of await mailboxIn(container).tenantsWithMailboxes(1000)) {
    const one = await syncMailboxesToTenant(container, tenantId, setup, {
      reassert: true,
      cause: "job",
    })
    total.changed += one.changed
    total.failed += one.failed
  }
  return total
}
