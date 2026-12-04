import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { MIGRATION_MODULE } from "../../modules/migration"
import type MigrationModuleService from "../../modules/migration/service"
import { LEGACY_ORDER_DETAIL_FIELDS, LEGACY_ORDER_LIST_FIELDS } from "./legacy-order-view"
import type { LegacyOrderRow } from "./legacy-order-view"

/**
 * The read routes' queries over the old-order archive (adr/0042 §4). The
 * caller names the customer: the session's in the store, the path's in the
 * panel; never an e-mail (an unbound row is reached only once the
 * migration claim binds it, adr/0042 takeover finding). The store also
 * leaves erased rows out (`erased_at: null`).
 */
export interface LegacyOrderScope {
  customer_id: string
  /** Erased rows too (the panel shows them labelled). */
  with_erased: boolean
}

/** A row's id, a customer's id: anything else is not found, as an unknown one. */
export const LEGACY_ORDER_ID = /^lord_[0-9A-Za-z]{1,64}$/
export const CUSTOMER_ID = /^cus_[0-9A-Za-z]{1,64}$/

const filtersOf = (scope: LegacyOrderScope): Record<string, unknown> => ({
  customer_id: scope.customer_id,
  ...(scope.with_erased ? {} : { erased_at: null }),
})

const migration = (container: MedusaContainer) =>
  container.resolve<MigrationModuleService>(MIGRATION_MODULE)

/** One page, newest first; equal dates by id, so pages never overlap or skip. */
export async function legacyOrderPage(
  container: MedusaContainer,
  scope: LegacyOrderScope,
  page: { limit: number; offset: number }
): Promise<{ rows: LegacyOrderRow[]; count: number }> {
  const [rows, count] = await migration(container).listAndCountLegacyOrders(filtersOf(scope), {
    select: [...LEGACY_ORDER_LIST_FIELDS],
    order: { placed_at: "DESC", id: "DESC" },
    skip: page.offset,
    take: page.limit,
  })
  return { rows: rows as unknown as LegacyOrderRow[], count }
}

/** The 404 an unknown, another customer's and (in the store) an erased order all answer. */
export const legacyOrderNotFound = () =>
  new MedusaError(MedusaError.Types.NOT_FOUND, "legacy_orders.unknown")

/**
 * One order of the customer's, or the one 404: a single query by id and
 * customer together, so another customer's order costs the same as none.
 */
export async function legacyOrderOf(
  container: MedusaContainer,
  scope: LegacyOrderScope,
  id: string
): Promise<LegacyOrderRow> {
  if (!LEGACY_ORDER_ID.test(id)) {
    throw legacyOrderNotFound()
  }
  const [row] = await migration(container).listLegacyOrders(
    { ...filtersOf(scope), id },
    { select: [...LEGACY_ORDER_DETAIL_FIELDS], take: 1 }
  )
  if (!row) {
    throw legacyOrderNotFound()
  }
  return row
}
