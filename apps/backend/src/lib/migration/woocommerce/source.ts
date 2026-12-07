import { z } from "@medusajs/framework/zod"
import { parseKey } from "@qticaret/server-kit"
import { parseEnv } from "../../env"
import { ProviderError, ValidationError } from "../../errors"
import type { PagedOrder, PeoplePage } from "../paged"
import type { MigrationSource, SourceCustomer, StepProblem } from "../types"
import { WOOCOMMERCE_PER_PAGE } from "./client"
import type { WooCommerceApi } from "./client"
import { orderOf } from "./orders"
import { customerOf, guestOf } from "./people"
import { wooCustomer, wooNote, wooOrder, wooProductKind, wooRefund } from "./records"
import type { WooNote, WooOrder, WooProductKind, WooRefund } from "./records"
import { countLine, emptyNotMoved } from "./summary"
import type { WooCommerceNotMoved } from "./summary"

/**
 * A WooCommerce site as a migration source (adr/0042; PR 3 of the
 * WooCommerce move): its customers, guest buyers and orders read through
 * the REST API a page at a time (`paged`), the run writing each page as it
 * comes. The catalogue still comes from the WordPress export; this source
 * gives no categories, products or pages. A shop selling in another
 * currency than lira is refused before anything is read: prices are never
 * converted. Lists are read oldest record first (`orderby=id`), which a
 * change on the site does not reorder, so a stopped run resumes at the
 * page it reached.
 */

const Currency = z.looseObject({ code: z.string().regex(/^[A-Z]{3}$/) })
const Ids = z.array(z.looseObject({ id: z.number().int().nonnegative() })).max(1)
const Any = z.array(z.unknown())
const KINDS_FIELDS = "id,type,virtual,downloadable"
// The product kinds a run remembers (lines name a product again and again)
const MAX_KINDS = 50_000

const none = <T>(): AsyncIterable<T> => ({
  [Symbol.asyncIterator]: () => ({ next: () => Promise.resolve({ done: true, value: undefined }) }),
})

/** `2024-01-01T09:30:00`: WooCommerce's filter date, read as GMT (`dates_are_gmt`). */
export const filterDate = (date: Date): string => date.toISOString().slice(0, 19)

// What a failed record is named by in the report: its id when it has one, else its place
const keyOf = (raw: unknown, page: number, index: number): string => {
  const id = (raw as { id?: unknown } | null)?.id
  return typeof id === "number" && Number.isInteger(id)
    ? String(id)
    : `${String(page)}#${String(index + 1)}`
}

export interface WooCommerceSourceOptions {
  /** Orders placed before it are not read (the owner's start date). */
  since?: Date | null
  /** The key guests are keyed with; the platform's PII key when not given (tests pass their own). */
  piiKey?: Buffer
}

export async function openWooCommerceSource(
  api: WooCommerceApi,
  siteUrl: string,
  options: WooCommerceSourceOptions = {}
): Promise<{ source: MigrationSource; notMoved: () => WooCommerceNotMoved }> {
  const { data: currency } = await api.get(["data", "currencies", "current"], Currency)
  if (currency.code !== "TRY") {
    throw new ValidationError("migration.woocommerce_currency")
  }
  const piiKey = options.piiKey ?? parseKey(parseEnv().PII_HASH_KEY, "PII_HASH_KEY")
  const tally = emptyNotMoved()
  try {
    // Coupons move in a later step: counted here, so the report says so
    tally.coupons =
      (await api.get(["coupons"], Ids, { query: { per_page: 1, _fields: "id" } })).total ?? 0
  } catch (error) {
    if (!(error instanceof ProviderError) || error.retryable) {
      throw error
    }
  }
  const kinds = new Map<number, WooProductKind>()

  /** The kinds of the products a page's lines name, one call for those not met before. */
  async function learnKinds(orders: readonly WooOrder[]): Promise<void> {
    const wanted = [
      ...new Set(orders.flatMap((order) => order.line_items.map((line) => line.product_id ?? 0))),
    ].filter((id) => id > 0 && !kinds.has(id))
    for (let start = 0; start < wanted.length; start += WOOCOMMERCE_PER_PAGE) {
      const ids = wanted.slice(start, start + WOOCOMMERCE_PER_PAGE)
      const { data } = await api.get(["products"], Any, {
        query: { include: ids.join(","), per_page: WOOCOMMERCE_PER_PAGE, _fields: KINDS_FIELDS },
      })
      for (const raw of data) {
        const kind = wooProductKind.safeParse(raw)
        if (kind.success && kinds.size < MAX_KINDS) {
          kinds.set(kind.data.id, kind.data)
        }
      }
    }
  }

  /** Refunds (their dates) and notes: a call each, only for an order the run writes. */
  async function extrasOf(raw: WooOrder) {
    const id = String(raw.id)
    let refunds: WooRefund[] | undefined
    if (raw.refunds.length > 0) {
      const { data } = await api.get(["orders", id, "refunds"], Any, {
        query: { per_page: WOOCOMMERCE_PER_PAGE },
      })
      refunds = data.flatMap((each) => {
        const refund = wooRefund.safeParse(each)
        return refund.success ? [refund.data] : []
      })
    }
    // Every order has notes (WooCommerce writes one at each status change): no field says so
    const { data } = await api.get(["orders", id, "notes"], Any, { query: { type: "any" } })
    const notes: WooNote[] = data.flatMap((each) => {
      const note = wooNote.safeParse(each)
      return note.success ? [note.data] : []
    })
    return { ...(refunds ? { refunds } : {}), notes }
  }

  async function* customers(from: number): AsyncGenerator<PeoplePage<SourceCustomer>> {
    const query = { role: "all", orderby: "id", order: "asc" }
    for await (const page of api.pages(["customers"], z.unknown(), { from, query })) {
      const items: SourceCustomer[] = []
      const problems: StepProblem[] = []
      page.items.forEach((raw, index) => {
        const parsed = wooCustomer.safeParse(raw)
        if (!parsed.success) {
          tally.unreadable_customers += 1
          problems.push({
            source_key: keyOf(raw, page.page, index),
            key: "migration.woocommerce_customer_invalid",
          })
          return
        }
        const outcome = customerOf(parsed.data)
        if (outcome.staff) {
          tally.staff_accounts += 1
          return
        }
        tally.foreign_addresses += outcome.foreign
        items.push(outcome.customer)
      })
      yield { page: page.page, totalPages: page.totalPages, items, problems }
    }
  }

  async function* orders(from: number, after: Date | null): AsyncGenerator<PeoplePage<PagedOrder>> {
    const query = {
      status: "any",
      orderby: "id",
      order: "asc",
      dates_are_gmt: true,
      ...(options.since ? { after: filterDate(options.since) } : {}),
      ...(after ? { modified_after: filterDate(after) } : {}),
    }
    for await (const page of api.pages(["orders"], z.unknown(), { from, query })) {
      const read: WooOrder[] = []
      const problems: StepProblem[] = []
      page.items.forEach((raw, index) => {
        const parsed = wooOrder.safeParse(raw)
        if (parsed.success) {
          read.push(parsed.data)
        } else {
          tally.refused_orders += 1
          problems.push({
            source_key: keyOf(raw, page.page, index),
            key: "migration.order_invalid",
          })
        }
      })
      await learnKinds(read)
      const items: PagedOrder[] = []
      for (const raw of read) {
        const mapped = orderOf(raw)
        if (!mapped.order) {
          tally.refused_orders += 1
          problems.push({ source_key: String(raw.id), key: mapped.refused })
          continue
        }
        for (const line of raw.line_items) {
          countLine(tally, kinds.get(line.product_id ?? 0))
        }
        tally.subscription_lines += Number(mapped.meta.subscription)
        tally.unknown_meta_orders += Number(mapped.meta.unknown)
        const guest = guestOf(raw, piiKey)
        tally.foreign_addresses += guest?.foreign ?? 0
        items.push({
          order: mapped.order,
          trimmed: mapped.trimmed === true,
          guest: guest?.customer ?? null,
          whole: async () => {
            const again = orderOf(raw, await extrasOf(raw))
            return again.order
              ? { order: again.order, trimmed: again.trimmed === true }
              : { refused: again.refused }
          },
        })
      }
      yield { page: page.page, totalPages: page.totalPages, items, problems }
    }
  }

  const site = new URL(siteUrl)
  return {
    source: {
      id: `woocommerce:${site.host}${site.pathname.replace(/\/+$/, "")}`,
      categories: none,
      brands: none,
      products: none,
      customers: none,
      orders: none,
      reviews: none,
      pages: none,
      paged: {
        customers,
        orders,
        told: (what, count = 1) => {
          if (what === "refused") {
            tally.refused_orders += count
          } else {
            tally.trimmed_orders += count
          }
        },
      },
    },
    notMoved: () => ({ ...tally }),
  }
}
