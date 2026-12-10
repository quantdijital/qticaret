import "server-only"
import type { AccountLegacyOrdersView, LegacyOrderPageView, Translate } from "@qticaret/ui"
import type {
  StoreLegacyOrderListResponse,
  StoreLegacyOrderResponse,
} from "@qticaret/types/legacy-orders"
import { isNotFound } from "@/lib/store-api/errors"
import { storeGet } from "@/lib/store-api/server"
import { legacyDate, legacyMoney, legacyOrderPageView, legacyStatus } from "./legacy-order-words"
import { routeTo } from "@qticaret/ui/routes"
import { localeOf } from "@qticaret/ui/lib/locale"

/** The customer's orders from the shop's previous site (adr/0042 §4), read only. */
const LIST_PATH = "/store/customers/me/legacy-orders"

const LEGACY_ID = /^[A-Za-z0-9_-]{1,64}$/

/** Rows shown at first, and added by each "Daha fazla göster". */
export const LEGACY_STEP = 10
/** The most the route answers at once (`limit` 1–50). */
const ROUTE_LIMIT = 50

/** Next's own signals (a redirect, a 404, a dynamic page) pass; anything else hides the section. */
const isFrameworkSignal = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "digest" in error

/**
 * The first `shown` of them for the orders page, newest first; `morePath`
 * the same page showing `LEGACY_STEP` more. Null when there are none or the
 * backend does not answer: the section is left out, the page stands.
 */
export async function customerLegacyOrders(
  shown: number,
  t: Translate,
  morePath: (shown: number) => string
): Promise<AccountLegacyOrdersView | null> {
  try {
    const rows: StoreLegacyOrderListResponse["legacy_orders"] = []
    let count = 0
    do {
      const page = await storeGet<StoreLegacyOrderListResponse>(LIST_PATH, {
        offset: rows.length,
        limit: Math.min(ROUTE_LIMIT, shown - rows.length),
      })
      count = page.count
      rows.push(...page.legacy_orders)
      if (page.legacy_orders.length === 0) {
        break
      }
    } while (rows.length < Math.min(shown, count))
    if (rows.length === 0) {
      return null
    }
    return {
      count,
      more: count > rows.length ? morePath(rows.length + LEGACY_STEP) : null,
      orders: rows.map((row) => ({
        number: row.number,
        placedAt: legacyDate(t, row.placed_at) ?? "",
        status: legacyStatus(t, row.status_code, row.source_status),
        total: legacyMoney(t, row.total, row.currency_code),
        itemCount: row.item_count,
        path: routeTo("accountLegacyOrder", localeOf(t), { id: row.id }),
      })),
    }
  } catch (error) {
    if (isFrameworkSignal(error)) {
      throw error
    }
    return null
  }
}

/** One of them whole; null when it is not this customer's (or not there). */
export async function customerLegacyOrder(
  id: string,
  t: Translate
): Promise<LegacyOrderPageView | null> {
  // A record id ("lord_01…"): anything else is not one, and never goes out
  if (!LEGACY_ID.test(id)) {
    return null
  }
  try {
    const { legacy_order } = await storeGet<StoreLegacyOrderResponse>(
      `${LIST_PATH}/${encodeURIComponent(id)}`
    )
    return legacyOrderPageView(t, legacy_order)
  } catch (error) {
    if (isNotFound(error)) {
      return null
    }
    throw error
  }
}
