import type { RemoteId } from "./types"

/**
 * A marketplace's settlement statement, read only (docs/entegrasyonlar/
 * entegrator-ozellikleri.md §7.1 "Hakediş/ödeme görünümü"): what each sale,
 * return and discount moved, the commission taken and what the shop is
 * paid. Money in kuruş throughout (one unit: the rows, the totals, the net
 * on the product row); never written to our books or invoices. Financial
 * data, not personal data.
 */

/** The kinds read (Trendyol `transactionType`; Other Financials such as delivery fees: next phase). */
export const SETTLEMENT_TYPES = [
  "Sale",
  "Return",
  "Discount",
  "DiscountCancel",
  "Coupon",
  "CouponCancel",
  "ProvisionPositive",
  "ProvisionNegative",
  "CommissionPositive",
  "CommissionNegative",
] as const
export type SettlementType = (typeof SETTLEMENT_TYPES)[number]

/** How far back the first read goes, and how much each daily read overlaps the last. */
export const SETTLEMENT_FIRST_DAYS = 30
export const SETTLEMENT_OVERLAP_DAYS = 3

export interface RemoteSettlement {
  remoteId: RemoteId
  type: SettlementType
  orderNumber: string | null
  packageId: string | null
  barcode: string | null
  transactionAt: Date
  paymentAt: Date | null
  paymentOrderId: string | null
  /** Kuruş: what the row takes from the shop, and what it gives. */
  debt: number
  credit: number
  /** Percent, as the marketplace gave it. */
  commissionRate: number | null
  /** Kuruş, signed as the marketplace gave it. */
  commissionAmount: number | null
  /** Kuruş: what the shop is paid for the row. */
  sellerRevenue: number | null
  currency: string
}

/** Lira as a marketplace sends it → kuruş; one place only (birim karışması, review checklist 1). */
export const liraToKurus = (lira: number): number => Math.round(lira * 100)

/** A price's net after the marketplace's commission, kuruş in and out. */
export function netAfterCommission(priceKurus: number, ratePercent: number): number {
  return Math.round(priceKurus - (priceKurus * ratePercent) / 100)
}

export interface SettlementRowLike {
  transaction_type: string
  order_number: string | null
  package_id: string | null
  transaction_at: Date | string
  payment_at: Date | string | null
  debt: number | string
  credit: number | string
  commission_amount: number | string | null
  seller_revenue: number | string | null
}

export interface SettlementTotals {
  sales: number
  returns: number
  discounts: number
  commission: number
  net: number
}

export interface SettlementOrder extends SettlementTotals {
  order_number: string
  package_id: string | null
  payment_at: string | null
  rows: number
}

const num = (value: number | string | null | undefined): number =>
  value === null || value === undefined ? 0 : Number(value)

const SALES = new Set(["Sale"])
const RETURNS = new Set(["Return"])
const DISCOUNTS = new Set(["Discount", "DiscountCancel", "Coupon", "CouponCancel"])

/**
 * The period's totals and one line an order (package): sales are the
 * credit of `Sale`, returns the debt of `Return`, discounts net of their
 * cancels; the commission and the net are the marketplace's own figures
 * summed (`commission_amount`, `seller_revenue`), never recomputed.
 */
export function summarize(rows: readonly SettlementRowLike[]): {
  totals: SettlementTotals
  orders: SettlementOrder[]
} {
  const totals: SettlementTotals = { sales: 0, returns: 0, discounts: 0, commission: 0, net: 0 }
  const orders = new Map<string, SettlementOrder>()
  for (const row of rows) {
    const key = `${row.order_number ?? "-"}|${row.package_id ?? ""}`
    const order = orders.get(key) ?? {
      order_number: row.order_number ?? "-",
      package_id: row.package_id,
      payment_at: null,
      rows: 0,
      sales: 0,
      returns: 0,
      discounts: 0,
      commission: 0,
      net: 0,
    }
    const credit = num(row.credit)
    const debt = num(row.debt)
    const add = (field: keyof SettlementTotals, value: number) => {
      order[field] += value
      totals[field] += value
    }
    if (SALES.has(row.transaction_type)) {
      add("sales", credit - debt)
    } else if (RETURNS.has(row.transaction_type)) {
      add("returns", debt - credit)
    } else if (DISCOUNTS.has(row.transaction_type)) {
      add("discounts", debt - credit)
    }
    add("commission", num(row.commission_amount))
    add("net", num(row.seller_revenue))
    order.rows += 1
    const paid = row.payment_at ? new Date(row.payment_at).toISOString() : null
    if (paid && (!order.payment_at || paid > order.payment_at)) {
      order.payment_at = paid
    }
    orders.set(key, order)
  }
  return { totals, orders: [...orders.values()] }
}
