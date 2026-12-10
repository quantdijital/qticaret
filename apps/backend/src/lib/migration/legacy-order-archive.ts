import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type {
  AdminLegacyOrderArchiveRow,
  AdminLegacyOrderCustomer,
} from "@qticaret/types/legacy-orders" with { "resolution-mode": "import" }
import { MIGRATION_MODULE } from "../../modules/migration"
import type MigrationModuleService from "../../modules/migration/service"
import type { LegacyOrderStatus } from "./legacy-order"
import { LEGACY_ORDER_ID, legacyOrderNotFound } from "./legacy-order-reads"
import {
  LEGACY_ORDER_DETAIL_FIELDS,
  LEGACY_ORDER_LIST_FIELDS,
  legacyOrderSummary,
} from "./legacy-order-view"
import type { LegacyOrderRow } from "./legacy-order-view"

/**
 * The panel's read of the whole old-order archive (adr/0042 §4, Siparişler
 * > Önceki platform): every customer's and the guests' rows, a page at a
 * time, each with who placed it. The per-customer reads stay in
 * `legacy-order-reads.ts`; the answers' shapes are the same view.
 */

type Container = Pick<MedusaContainer, "resolve">

// Customers a search's text may name: enough for a person, not a scan of the list
const CUSTOMER_MATCHES = 200

const migration = (container: Container) =>
  container.resolve<MigrationModuleService>(MIGRATION_MODULE)

interface CustomerRow {
  id: string
  email?: string | null
  first_name?: string | null
  last_name?: string | null
  company_name?: string | null
}

const fullName = (row: CustomerRow): string | null => {
  const name = [row.first_name, row.last_name].filter(Boolean).join(" ").trim()
  return name === "" ? (row.company_name ?? null) : name
}

// Medusa's filter types do not know `q`; the customer module takes it as its free-text search
const textOf = (q: string): Record<string, unknown> => ({ q })

/** The customers whose name or e-mail the text meets (the customer module's own search). */
async function customersMatching(container: Container, q: string): Promise<string[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "customer",
    fields: ["id"],
    filters: textOf(q),
    pagination: { take: CUSTOMER_MATCHES },
  })
  return (data as { id: string }[]).map((row) => row.id)
}

async function customersById(
  container: Container,
  ids: string[]
): Promise<Map<string, CustomerRow>> {
  if (ids.length === 0) {
    return new Map()
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "customer",
    fields: ["id", "email", "first_name", "last_name", "company_name"],
    filters: { id: ids },
  })
  return new Map((data as CustomerRow[]).map((row) => [row.id, row]))
}

/**
 * Who placed it: the customer it is bound to, else the old order's billing
 * name (a guest). An erased one names nobody (KVKK), only its customer's
 * page, which shows them erased too.
 */
export function archiveCustomerOf(
  row: LegacyOrderRow,
  customer: CustomerRow | undefined,
  billingName: string | null
): AdminLegacyOrderCustomer {
  const id = typeof row["customer_id"] === "string" ? row["customer_id"] : null
  const erased = row["erased_at"] !== null && row["erased_at"] !== undefined
  if (erased) {
    return { id, name: null, email: null }
  }
  return {
    id,
    name: (customer ? fullName(customer) : null) ?? billingName,
    email: customer?.email ?? null,
  }
}

export interface LegacyArchiveQuery {
  q?: string | undefined
  status?: LegacyOrderStatus | undefined
  limit: number
  offset: number
}

/** One page of the archive, newest first, each row with who placed it. */
export async function legacyArchivePage(
  container: Container,
  query: LegacyArchiveQuery
): Promise<{ rows: AdminLegacyOrderArchiveRow[]; count: number }> {
  const q = query.q?.trim() ?? ""
  const customerIds = q === "" ? [] : await customersMatching(container, q)
  const { hits, count } = await migration(container).legacyArchivePage(
    { q, customer_ids: customerIds, status_code: query.status },
    { limit: query.limit, offset: query.offset }
  )
  if (hits.length === 0) {
    return { rows: [], count }
  }
  const listed = await migration(container).listLegacyOrders(
    { id: hits.map((hit) => hit.id) },
    { select: [...LEGACY_ORDER_LIST_FIELDS, "customer_id"], take: null }
  )
  const byId = new Map(
    (listed as unknown as LegacyOrderRow[]).map((row) => [String(row["id"]), row])
  )
  const bound = [
    ...new Set(
      [...byId.values()].flatMap((row) =>
        typeof row["customer_id"] === "string" ? [row["customer_id"]] : []
      )
    ),
  ]
  const customers = await customersById(container, bound)
  const rows = hits.flatMap((hit) => {
    const row = byId.get(hit.id)
    if (!row) {
      return []
    }
    const customer =
      typeof row["customer_id"] === "string" ? customers.get(row["customer_id"]) : undefined
    return [
      {
        ...legacyOrderSummary(row, "admin"),
        customer: archiveCustomerOf(row, customer, hit.billing_name),
      },
    ]
  })
  return { rows, count }
}

/**
 * The archive's ids alone and its size, never anyone in it: what the
 * panel asks to know whether to draw its tab (`fields=id`, not recorded
 * as a read of personal data).
 */
export async function legacyArchiveIds(
  container: Container,
  page: { limit: number; offset: number }
): Promise<{ ids: string[]; count: number }> {
  const { hits, count } = await migration(container).legacyArchivePage({}, page)
  return { ids: hits.map((hit) => hit.id), count }
}

/**
 * One old order by its id alone, a guest's or an erased one's too (the
 * panel shows it erased); an id that is not one answers the one 404.
 * Its `customer_id` is read for the audit record only: the view never
 * answers it.
 */
export async function legacyOrderById(container: Container, id: string): Promise<LegacyOrderRow> {
  if (!LEGACY_ORDER_ID.test(id)) {
    throw legacyOrderNotFound()
  }
  const [row] = await migration(container).listLegacyOrders(
    { id },
    { select: [...LEGACY_ORDER_DETAIL_FIELDS, "customer_id"], take: 1 }
  )
  if (!row) {
    throw legacyOrderNotFound()
  }
  return row
}
