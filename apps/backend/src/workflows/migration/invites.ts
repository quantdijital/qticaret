import type { ICustomerModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { anyEmailOf, emailKey } from "../../lib/migration/customer-record"
import { MIGRATION_MODULE } from "../../modules/migration"
import type MigrationModuleService from "../../modules/migration/service"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type { NotificationSettings } from "../../modules/platform-settings/sections/notifications"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { brandOf } from "../messaging/brand"
import { sendMessageWorkflow } from "../messaging/send-message"

type Container = Pick<MedusaContainer, "resolve">

/** The share of the shop's e-mails a day the invitations take at most: orders keep the rest. */
export const INVITE_SHARE = 0.5

const WAITING = { kind: "customer", invite_queued_at: { $ne: null }, invited_at: null }

const startOfDay = (now: Date) => new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`)

/** The invitations' queue: queued in all, told, still waiting, told today. */
export async function inviteStatus(container: Container, now: Date = new Date()) {
  const migration = container.resolve<MigrationModuleService>(MIGRATION_MODULE)
  const count = async (filters: Record<string, unknown>) =>
    (await migration.listAndCountMigrationItems(filters, { take: 1, select: ["id"] }))[1]
  return {
    queued: await count({ kind: "customer", invite_queued_at: { $ne: null } }),
    invited: await count({ kind: "customer", invited_at: { $ne: null } }),
    waiting: await count(WAITING),
    today: await count({ kind: "customer", invited_at: { $gte: startOfDay(now) } }),
  }
}

const AUDIENCE_PAGE = 500

/**
 * Of these moved customers (account-less records), how many there are and
 * which ones' address has an account here, whatever the case it was
 * written in (the claim compares lower-cased): they get the sign-in
 * invitation.
 */
async function withAccounts(
  customers: ICustomerModuleService,
  ids: readonly string[]
): Promise<{ moved: number; holders: Set<string> }> {
  if (ids.length === 0) {
    return { moved: 0, holders: new Set() }
  }
  const moved = await customers.listCustomers(
    { id: [...ids], has_account: false },
    { select: ["id", "email"], take: null }
  )
  const emails = moved.flatMap((row) => (row.email ? [row.email] : []))
  const accounts =
    emails.length === 0
      ? []
      : await customers.listCustomers(
          { ...anyEmailOf(emails), has_account: true },
          { select: ["email"], take: null }
        )
  const held = new Set(accounts.map((row) => emailKey(row.email)))
  return {
    moved: moved.length,
    holders: new Set(
      moved.flatMap((row) => (row.email && held.has(emailKey(row.email)) ? [row.id] : []))
    ),
  }
}

/**
 * Who the invitations are for, before the owner queues them: moved
 * customers (never guests, nor one whose record was already taken) whose
 * address has no account here (they get the sign-up link) and those whose
 * address has one (they get the sign-in link, the same key).
 */
export async function inviteAudience(
  container: Container
): Promise<{ no_account: number; has_account: number }> {
  const migration = container.resolve<MigrationModuleService>(MIGRATION_MODULE)
  const customers = container.resolve<ICustomerModuleService>(Modules.CUSTOMER)
  const counts = { no_account: 0, has_account: 0 }
  for (let skip = 0; ; skip += AUDIENCE_PAGE) {
    const items = await migration.listMigrationItems(
      { kind: "customer", status: "done", target_id: { $ne: null }, adopted_at: null },
      { select: ["source_key", "target_id"], skip, take: AUDIENCE_PAGE, order: { id: "ASC" } }
    )
    const ids = items.flatMap((item) =>
      item.target_id && !item.source_key.startsWith("guest:") ? [item.target_id] : []
    )
    const { moved, holders } = await withAccounts(customers, ids)
    counts.has_account += holders.size
    counts.no_account += moved - holders.size
    if (items.length < AUDIENCE_PAGE) {
      return counts
    }
  }
}

export type InviteStop = "no_storefront" | "daily_share" | "over_quota" | "channel_off" | null

/**
 * Today's share of the queued invitations (F14.5, adr/0042 §6): the
 * shop's day split so orders always have their half, a stop when the
 * e-mail channel is off or the day is full. A send that failed waits for
 * the next day; one not to be sent (an account opened meanwhile, an
 * address that takes no mail) is done with. Nothing goes before the
 * storefront has an address to link to.
 */
export async function sendInvites(
  container: Container,
  now: Date = new Date()
): Promise<{ sent: number; stopped: InviteStop }> {
  if (!(await brandOf(container)).storefrontUrl) {
    return { sent: 0, stopped: "no_storefront" }
  }
  const migration = container.resolve<MigrationModuleService>(MIGRATION_MODULE)
  const settings = (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("notifications")) as unknown as NotificationSettings
  const share = Math.floor(settings.email_daily_limit * INVITE_SHARE)
  const allowance = share - (await inviteStatus(container, now)).today
  if (allowance <= 0) {
    return { sent: 0, stopped: "daily_share" }
  }
  const items = await migration.listMigrationItems(WAITING, {
    select: ["id", "target_id"],
    take: allowance,
    order: { id: "ASC" },
  })
  // An address with an account here gets the sign-in invitation, decided as it goes
  const { holders } = await withAccounts(
    container.resolve<ICustomerModuleService>(Modules.CUSTOMER),
    items.flatMap((item) => item.target_id ?? [])
  )
  const done: string[] = []
  let sent = 0
  let stopped: InviteStop = null
  for (const item of items) {
    const { result } = await sendMessageWorkflow(container as MedusaContainer).run({
      input: {
        template: holders.has(item.target_id ?? "")
          ? "account.migration_invite_sign_in"
          : "account.migration_invite",
        resource_id: item.target_id ?? "",
        key: "migration",
      },
    })
    const outcome = (result as { email?: string }).email
    if (outcome === "over_quota" || outcome === "channel_off") {
      stopped = outcome
      break
    }
    if (outcome === "failed") {
      continue
    }
    sent += outcome === "sent" ? 1 : 0
    done.push(item.id)
  }
  if (done.length > 0) {
    await migration.updateMigrationItems(done.map((id) => ({ id, invited_at: now })))
  }
  return { sent, stopped }
}
