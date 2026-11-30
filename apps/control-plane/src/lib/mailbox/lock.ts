import type { MedusaContainer } from "@medusajs/framework/types"
import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

type Container = Pick<MedusaContainer, "resolve">

/** The lock's name for a shop: hashed by Postgres (`hashtext`). */
export const mailDomainLockKey = (tenantId: string): string => `mail-domain:${tenantId}`

/** The lock's name for a shop's mailboxes being fitted to its status and allowance. */
export const mailboxSyncLockKey = (tenantId: string): string => `mailbox-sync:${tenantId}`

/**
 * One fit of a shop's mailboxes at a time (PR #582 review O-4): the job,
 * a staff decision's `syncMailboxesNow` and a status move's
 * `syncMailboxesSoon` would otherwise read the same rows and call the
 * provider in opposite directions. Its own key, so it never waits on (or
 * inside) `withMailDomainLock`. Not re-entrant.
 */
export async function withMailboxSyncLock<T>(
  container: Container,
  tenantId: string,
  run: () => Promise<T>
): Promise<T> {
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
  return await pg.transaction(async (trx) => {
    await trx.raw("SELECT pg_advisory_xact_lock(hashtext(?))", [mailboxSyncLockKey(tenantId)])
    return await run()
  })
}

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
