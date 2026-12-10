import type { ICustomerModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { createCustomersWorkflow } from "@medusajs/medusa/core-flows"
import { isValidationError } from "../../lib/errors"
import {
  anyEmailOf,
  customerDataOf,
  emailKey,
  phoneOf,
  usableEmail,
} from "../../lib/migration/customer-record"
import { erasedEmailKeyOf, erasedKeyOf } from "../../lib/migration/erased"
import type { SourceCustomer, StepProblem, StepProgress } from "../../lib/migration/types"
import { MESSAGING_MODULE } from "../../modules/messaging"
import type MessagingModuleService from "../../modules/messaging/service"
import { MIGRATION_MODULE } from "../../modules/migration"
import type MigrationModuleService from "../../modules/migration/service"

type Container = Pick<MedusaContainer, "resolve">

// Old orders live in ./orders; kept importable from here (run.ts)
export { migrateOrders } from "./orders"

const BATCH = 100

/**
 * New account-less customers made; a batch the module refuses is made one
 * by one, so a single bad record is a problem row, never the run's end.
 */
async function createFresh(
  container: Container,
  fresh: readonly SourceCustomer[]
): Promise<{ made: { id: string; email: string }[]; failed: SourceCustomer[] }> {
  const create = (customers: readonly SourceCustomer[]) =>
    createCustomersWorkflow(container as MedusaContainer).run({
      input: { customersData: customers.map(customerDataOf) },
    })
  try {
    return { made: (await create(fresh)).result, failed: [] }
  } catch {
    const made: { id: string; email: string }[] = []
    const failed: SourceCustomer[] = []
    for (const customer of fresh) {
      try {
        made.push(...(await create([customer])).result)
      } catch {
        failed.push(customer)
      }
    }
    return { made, failed }
  }
}

export interface CustomerCounts {
  read: number
  created: number
  found: number
  skipped: number
  /** Consents to commercial messages kept, per channel given. */
  consents: number
}

/**
 * Consent the old platform recorded with its date (adr/0042 §5), kept as
 * given then, from the import: only for an address with no answer here (a
 * newer one, a withdrawal, wins); İYS hears of it as of any consent. One
 * without a date is not consent, and an address the platform cannot take
 * keeps none. How many were kept.
 */
async function keepConsents(
  container: Container,
  source: string,
  run: string,
  customers: readonly SourceCustomer[],
  ids: ReadonlyMap<string, string>
): Promise<number> {
  const messaging = container.resolve<MessagingModuleService>(MESSAGING_MODULE)
  const now = Date.now()
  let kept = 0
  for (const customer of customers) {
    const given = [
      ["email", customer.marketing?.email ?? null, customer.email] as const,
      ["sms", customer.marketing?.sms ?? null, phoneOf(customer.phone)] as const,
    ]
    for (const [channel, at, address] of given) {
      if (!at || !address || at.getTime() > now) {
        continue
      }
      try {
        const { changed } = await messaging.recordConsent({
          channel,
          address,
          status: "granted",
          source: "import",
          customer_id: ids.get(emailKey(customer.email)) ?? null,
          given_at: at,
          only_new: true,
          // Which run brought it, from which of the source's records
          evidence: { origin: "migration", source, run, record: customer.source_key },
        })
        kept += changed ? 1 : 0
      } catch (error) {
        if (!isValidationError(error)) {
          throw error
        }
      }
    }
  }
  return kept
}

/**
 * The source's customers here (F14, adr/0042 §5): one whose e-mail the
 * shop knows already as an account-less customer is left as it is (its
 * live data wins); the rest made without a password (they set one through
 * the invitation, F14.5). A registered account is never matched by e-mail
 * alone: its owner gets an account-less record of their own, and its old
 * orders reach the account only through the signed invitation's claim
 * (adopt.ts). A person erased here (their record's key, or their e-mail's
 * digest: erased as a live customer, or under another source) is not made
 * again, never invited. Consent to commercial messages only as the source
 * dated it, never made up. A dry run counts. The e-mails to customer ids
 * (account-less ones only), for their old orders.
 */
export async function migrateCustomers(
  container: Container,
  source: string,
  run: string,
  customers: readonly SourceCustomer[],
  apply: boolean,
  progress: StepProgress
): Promise<{ counts: CustomerCounts; ids: Map<string, string>; problems: StepProblem[] }> {
  const service = container.resolve<ICustomerModuleService>(Modules.CUSTOMER)
  const counts: CustomerCounts = {
    read: customers.length,
    created: 0,
    found: 0,
    skipped: 0,
    consents: 0,
  }
  const migration = container.resolve<MigrationModuleService>(MIGRATION_MODULE)
  const ids = new Map<string, string>()
  const skipped: string[] = []
  const unique = new Map<string, SourceCustomer>()
  // Erased here (KVKK): their record keeps only a digest of their key, and they stay erased
  const erased = await migration.targetsOf(
    source,
    "customer",
    customers.map((customer) => erasedKeyOf(customer.source_key))
  )
  // …and by their e-mail's digest, whichever record or source they were erased under
  const erasedEmails = await migration.erasedAmong(
    customers.flatMap((customer) =>
      usableEmail(customer.email) ? [erasedEmailKeyOf(customer.email)] : []
    )
  )
  const gone: string[] = []
  const newlyGone: string[] = []
  for (const customer of customers) {
    if (erased.has(erasedKeyOf(customer.source_key))) {
      gone.push(customer.source_key)
      continue
    }
    if (!usableEmail(customer.email)) {
      skipped.push(customer.source_key)
      continue
    }
    if (erasedEmails.has(erasedEmailKeyOf(customer.email))) {
      gone.push(customer.source_key)
      newlyGone.push(customer.source_key)
      continue
    }
    unique.set(emailKey(customer.email), customer)
  }
  counts.skipped = skipped.length + gone.length
  const failed: string[] = []
  const all = [...unique.values()]
  for (let start = 0; start < all.length; start += BATCH) {
    const batch = all.slice(start, start + BATCH)
    // Account-less ones only: a registered account is reached through the claim, never by e-mail
    const known = await service.listCustomers(
      { ...anyEmailOf(batch.map((customer) => customer.email)), has_account: false },
      { select: ["id", "email"], take: null }
    )
    for (const row of known) {
      ids.set(emailKey(row.email), row.id)
    }
    const fresh = batch.filter((customer) => !ids.has(emailKey(customer.email)))
    counts.found += batch.length - fresh.length
    if (!apply) {
      counts.created += fresh.length
    } else if (fresh.length > 0) {
      const { made, failed: refused } = await createFresh(container, fresh)
      for (const row of made) {
        ids.set(emailKey(row.email), row.id)
      }
      counts.created += made.length
      failed.push(...refused.map((customer) => customer.source_key))
    }
    if (apply) {
      counts.consents += await keepConsents(container, source, run, batch, ids)
    } else {
      // At most: an address with an answer here keeps its own
      for (const customer of batch) {
        counts.consents += Number(Boolean(customer.marketing?.email))
        counts.consents += Number(Boolean(customer.marketing?.sms && customer.phone))
      }
    }
    await progress(start + batch.length, all.length)
  }
  counts.skipped += failed.length
  if (apply) {
    await migration.remember(source, "customer", [
      ...[...unique.values()].map((customer) => {
        const id = ids.get(emailKey(customer.email)) ?? null
        return {
          source_key: customer.source_key,
          target_id: id,
          status: id ? ("done" as const) : ("failed" as const),
          ...(id ? {} : { error_code: "migration.customer_write_failed" }),
        }
      }),
      ...skipped.map((key) => ({
        source_key: key,
        target_id: null,
        status: "skipped" as const,
        error_code: "migration.email_invalid",
      })),
      // Remembered as erased (by their key's digest): never invited, their orders written erased
      ...newlyGone.map((key) => ({
        source_key: erasedKeyOf(key),
        target_id: null,
        status: "skipped" as const,
        error_code: "migration.customer_erased",
      })),
    ])
  }
  return {
    counts,
    ids,
    problems: [
      ...skipped.map((key) => ({ source_key: key, key: "migration.email_invalid" })),
      ...failed.map((key) => ({ source_key: key, key: "migration.customer_write_failed" })),
      // Named by their digest: the report keeps no key of an erased person
      ...gone.map((key) => ({ source_key: erasedKeyOf(key), key: "migration.customer_erased" })),
    ],
  }
}
