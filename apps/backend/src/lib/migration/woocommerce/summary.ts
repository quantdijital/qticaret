import type { NotMoved } from "../sources/wordpress/summary"
import type { WooProductKind } from "./records"

/**
 * What a WooCommerce run read but did not move, each counted (adr/0042;
 * owner's decision 2026-12-04: nothing is skipped silently): the job's
 * `result_summary.woocommerce.not_moved` and the report's lines. Extends
 * the WordPress export's `NotMoved` with the connection's own kinds.
 */
export interface WooCommerceNotMoved extends Pick<NotMoved, "coupons"> {
  /** WordPress accounts that run the shop (administrator, shop manager, editor, …). */
  staff_accounts: number
  /** Customers' and guests' addresses outside Türkiye (the platform keeps Turkish ones). */
  foreign_addresses: number
  /** Order lines of a subscription product, and subscription renewal orders. */
  subscription_lines: number
  /** Order lines of a booking product (WooCommerce Bookings and kin). */
  booking_lines: number
  /** Order lines of a downloadable product: the files are not moved. */
  downloadable_lines: number
  /** Order lines of a virtual product (no shipment). */
  virtual_lines: number
  /** Orders carrying a tracking- or invoice-looking meta key no known plugin wrote (order-meta.ts). */
  unknown_meta_orders: number
  /** Orders whose detail was cut to the archive's caps (lines, notes, text length). */
  trimmed_orders: number
  /** Orders the archive refused (unreadable, or still too large after the cut). */
  refused_orders: number
  /** Customer records the site sent bent (counted, never fatal). */
  unreadable_customers: number
}

export const emptyNotMoved = (): WooCommerceNotMoved => ({
  coupons: 0,
  staff_accounts: 0,
  foreign_addresses: 0,
  subscription_lines: 0,
  booking_lines: 0,
  downloadable_lines: 0,
  virtual_lines: 0,
  unknown_meta_orders: 0,
  trimmed_orders: 0,
  refused_orders: 0,
  unreadable_customers: 0,
})

/** The kinds of product a line counts under, from the product's own type and flags. */
export function countLine(tally: WooCommerceNotMoved, kind: WooProductKind | undefined): void {
  const type = (kind?.type ?? "").toLowerCase()
  if (type.includes("subscription")) {
    tally.subscription_lines += 1
  }
  if (type.includes("booking") || type.includes("accommodation")) {
    tally.booking_lines += 1
  }
  if (kind?.downloadable) {
    tally.downloadable_lines += 1
  }
  if (kind?.virtual) {
    tally.virtual_lines += 1
  }
}

/** What a WooCommerce run tells beside its counts: the job's `result_summary.woocommerce`. */
export interface WooCommerceSummary {
  not_moved: WooCommerceNotMoved
  /** Guest buyers read from orders (account-less customers, in the customer counts too). */
  guests: number
  /** Orders changed after this time were read (a later run's difference); null: every order. */
  orders_after: string | null
  /** Orders placed before this day were not read (the owner's start date, YYYY-MM-DD); null: none. */
  since: string | null
  /**
   * The run stopped early because of the site (a budget spent, busy, out of
   * reach): what moved stays and the next run continues; null: it finished.
   */
  paused: { code: string; message: string } | null
}
