import type { MedusaContainer } from "@medusajs/framework/types"
import { erasedEmail } from "../../../lib/compliance/retention"
import { erasedEmailKeyOf, erasedKeyOf } from "../../../lib/migration/erased"
import { erasedLegacyDetail } from "../../../lib/migration/legacy-order-rules"
import { MIGRATION_MODULE } from "../../../modules/migration"
import type MigrationModuleService from "../../../modules/migration/service"

type Container = Pick<MedusaContainer, "resolve">

/** The e-mails among a person's addresses (the rest are phone numbers), as kept: trimmed, lower-case. */
export const emailsOf = (addresses: readonly string[]): string[] => [
  ...new Set(
    addresses
      .filter((address) => address.includes("@"))
      .map((address) => address.trim().toLowerCase())
  ),
]

/**
 * Their orders from the shop's old platform (F14, adr/0042 §4): bound to
 * their account, or sent from an e-mail of theirs and bound to nobody (a
 * guest's there; one bound to another customer is that customer's). The
 * e-mail, their note and the detail's personal fields go
 * (`erasedLegacyDetail`), the row is marked erased; amounts and lines
 * stay, as an order's do. Their e-mails are kept as keyed digests, so a
 * later run writes any old order from them in erased form, a new one too.
 */
export async function eraseLegacyOrders(
  container: Container,
  customerId: string,
  addresses: string[]
) {
  const migration = container.resolve<MigrationModuleService>(MIGRATION_MODULE)
  const emails = emailsOf(addresses)
  // Every row: a list without `take` is whole here, said outright all the same
  const config = { select: ["id", "detail", "erased_at"], take: null }
  const [byCustomer, byAddress] = await Promise.all([
    migration.listLegacyOrders({ customer_id: customerId }, config),
    emails.length ? migration.listLegacyOrders({ email: emails, customer_id: null }, config) : [],
  ])
  const rows = [...new Map([...byCustomer, ...byAddress].map((row) => [row.id, row])).values()]
  if (rows.length > 0) {
    const now = new Date()
    await migration.updateLegacyOrders(
      rows.map((row) => ({
        id: row.id,
        email: erasedEmail(customerId),
        customer_note: null,
        detail: erasedLegacyDetail(row.detail),
        // Run again, it keeps the first erasure's time
        erased_at: row.erased_at ?? now,
      }))
    )
  }
  await migration.rememberErased(emails.map(erasedEmailKeyOf))
  // The migration's record of them keeps a digest of their key: a run again leaves them erased
  const moved = await migration.listMigrationItems(
    { kind: "customer", target_id: customerId },
    { select: ["id", "source_key"], take: null }
  )
  if (moved.length > 0) {
    await migration.updateMigrationItems(
      moved.map((item) => ({
        id: item.id,
        source_key: erasedKeyOf(item.source_key),
        target_id: null,
        status: "skipped" as const,
        error_code: "migration.customer_erased",
        old_url: null,
      }))
    )
  }
}
