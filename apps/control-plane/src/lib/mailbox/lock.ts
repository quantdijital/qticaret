import type { MedusaContainer } from "@medusajs/framework/types"
import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

type Container = Pick<MedusaContainer, "resolve">

/** The lock's name for a shop: hashed by Postgres (`hashtext`). */
export const mailDomainLockKey = (tenantId: string): string => `mail-domain:${tenantId}`

/**
 * Who takes a shop's domain's mail, one at a time (docs/27 M7 security
 * review D6): turning its mailboxes on (M7) and turning its free
 * forwarding on (M6) are two modules' changes that each refuse while the
 * other is on; under this lock, a transaction-scoped Postgres advisory
 * lock on `mail-domain:<shop>` held on its own connection while `run`
 * works, the second reads what the first left, so both never pass. As
 * `withBillingLock`: not re-entrant.
 */
export async function withMailDomainLock<T>(
  container: Container,
  tenantId: string,
  run: () => Promise<T>
): Promise<T> {
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
  return await pg.transaction(async (trx) => {
    await trx.raw("SELECT pg_advisory_xact_lock(hashtext(?))", [mailDomainLockKey(tenantId)])
    return await run()
  })
}
