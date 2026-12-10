import type { ICustomerModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { anyEmailOf } from "../../lib/migration/customer-record"
import { erasedEmailKeyOf, erasedKeyOf } from "../../lib/migration/erased"
import { legacyWriteOf } from "../../lib/migration/legacy-order-rules"
import type { PagedOrder, PagedPeopleSource } from "../../lib/migration/paged"
import type { SourceCustomer, SourceOrder } from "../../lib/migration/types"
import { MIGRATION_MODULE } from "../../modules/migration"
import type MigrationModuleService from "../../modules/migration/service"
import { migrateOrders } from "./orders"
import type { OrderCounts } from "./orders"
import type { ReportProblem } from "./report"

type Container = Pick<MedusaContainer, "resolve">

const emailKey = (email: string) => email.trim().toLowerCase()

/**
 * One page of a paged source's orders written (run-people.ts): its guest
 * buyers made first (account-less, never invited; one whose e-mail was
 * erased here is not made again), each order to the customer its account
 * became (by the account's key, else by e-mail), an order of an erased
 * account in erased form. Only an order the run writes (new, or changed
 * on the site since it was kept) is read whole (refunds' dates, notes):
 * an unchanged one costs no call. A dry run reads nothing more and writes
 * nothing.
 */
export async function writeOrderPage(
  container: Container,
  sourceId: string,
  paged: PagedPeopleSource,
  items: readonly PagedOrder[],
  run: {
    apply: boolean
    problems: ReportProblem[]
    /** Writes customers (the guests), their counts the run's; their e-mails to ids. */
    writeCustomers: (customers: readonly SourceCustomer[]) => Promise<Map<string, string>>
  }
): Promise<{ counts: OrderCounts & { refused: number }; guests: number; newest: string | null }> {
  const migration = container.resolve<MigrationModuleService>(MIGRATION_MODULE)
  let refused = 0
  // A guest whose e-mail was erased here is not made again (KVKK)
  const guests = [
    ...new Map(
      items.flatMap((item) => (item.guest ? [[item.guest.source_key, item.guest] as const] : []))
    ).values(),
  ]
  const gone = await migration.erasedAmong(guests.map((guest) => erasedEmailKeyOf(guest.email)))
  const living = guests.filter((guest) => !gone.has(erasedEmailKeyOf(guest.email)))
  const ids = new Map(living.length > 0 ? await run.writeCustomers(living) : [])
  const customers = container.resolve<ICustomerModuleService>(Modules.CUSTOMER)
  // The accounts that placed them: what their records became (an account-less
  // customer: a registered account gets old orders only through the claim), or their erasure
  const accounts = [...new Set(items.flatMap((item) => item.order.customer_source_key ?? []))]
  const targets = await migration.targetsOf(sourceId, "customer", accounts)
  const targetIds = [...targets.values()].flatMap((target) => target.target_id ?? [])
  const accountless = new Set(
    targetIds.length === 0
      ? []
      : (
          await customers.listCustomers(
            { id: targetIds, has_account: false },
            { select: ["id"], take: null }
          )
        ).map((row) => row.id)
  )
  for (const [key, target] of targets) {
    if (target.target_id && accountless.has(target.target_id)) {
      ids.set(key, target.target_id)
    }
  }
  const erasedAccounts = await migration.targetsOf(sourceId, "customer", accounts.map(erasedKeyOf))
  const erased = new Set(
    items
      .filter((item) => {
        const key = item.order.customer_source_key
        return key !== undefined && erasedAccounts.has(erasedKeyOf(key))
      })
      .map((item) => item.order.source_key)
  )
  // Orders of an account-less customer here by e-mail (one the shop had before the move)
  const emails = [
    ...new Set(
      items.flatMap((item) =>
        item.order.customer_email ? [emailKey(item.order.customer_email)] : []
      )
    ),
  ].filter((email) => !ids.has(email))
  if (emails.length > 0) {
    const known = await customers.listCustomers(
      { ...anyEmailOf(emails), has_account: false },
      { select: ["id", "email"], take: null }
    )
    known.forEach((row) => ids.set(emailKey(row.email), row.id))
  }
  // An order the run writes is read whole first (refunds' dates, notes); an unchanged one is not
  const kept = await migration.legacyOrderStamps(
    sourceId,
    items.map((item) => item.order.source_key)
  )
  const orders: SourceOrder[] = []
  for (const item of items) {
    const writes =
      !erased.has(item.order.source_key) &&
      legacyWriteOf(kept.get(item.order.source_key), item.order) !== "keep"
    if (!writes || !run.apply) {
      if (writes && item.trimmed) {
        paged.told("trimmed")
      }
      orders.push(item.order)
      continue
    }
    const whole = await item.whole()
    if (!whole.order) {
      paged.told("refused")
      refused += 1
      run.problems.push({ source_key: item.order.source_key, key: whole.refused, kind: "order" })
      continue
    }
    if (whole.trimmed) {
      paged.told("trimmed")
    }
    orders.push(whole.order)
  }
  const done = await migrateOrders(
    container,
    sourceId,
    orders,
    ids,
    run.apply,
    () => Promise.resolve(),
    erased
  )
  paged.told("refused", done.problems.length)
  run.problems.push(...done.problems.map((problem) => ({ ...problem, kind: "order" as const })))
  const times = orders.flatMap((order) =>
    order.full?.source_modified_at ? [order.full.source_modified_at.toISOString()] : []
  )
  return {
    counts: {
      read: done.read,
      added: done.added,
      updated: done.updated,
      erased: done.erased,
      refused: refused + done.problems.length,
    },
    guests: living.length,
    newest: times.length > 0 ? times.reduce((a, b) => (a > b ? a : b)) : null,
  }
}
