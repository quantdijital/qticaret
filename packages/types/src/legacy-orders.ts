/**
 * Orders from a shop's previous platform (adr/0042 §4): a read-only
 * archive, never live orders here. The storefront's account pages read
 * `GET /store/customers/me/legacy-orders[/:id]`, the panel's customer page
 * `GET /admin/customers/:id/legacy-orders[/:order_id]`. One shape for every
 * source: an order kept in the short form (Shopify, a file) has `form:
 * "short"`, nulls for what it lacks and its line summary in `lines`.
 *
 * Amounts are text as the old shop showed them, in lira ("1299.90"; a
 * refund may be negative), never kuruş. Dates are ISO 8601.
 *
 * Links (`tracking[].url`, `invoice.url`) are https addresses on the old
 * platform's side, checked by the server; a page shows them with
 * `target="_blank" rel="noopener noreferrer"`, never fetches them.
 */

/** The fixed statuses an old order is shown with (labels are the client's i18n). */
export type LegacyOrderStatusCode =
  | "pending_payment"
  | "processing"
  | "on_hold"
  | "completed"
  | "cancelled"
  | "refunded"
  | "failed"
  | "other"

/** `full`: read whole from its source (WooCommerce); `short`: number, date, total, status and lines only. */
export type LegacyOrderForm = "full" | "short"

export interface LegacyOrderAddress {
  first_name: string | null
  last_name: string | null
  company: string | null
  address_1: string | null
  address_2: string | null
  /** İlçe. */
  city: string | null
  /** İl. */
  province: string | null
  postal_code: string | null
  country_code: string | null
  phone: string | null
  email: string | null
}

/** A bought line; a short-form one has `variant`, `unit_price`, `subtotal`, `tax` null. */
export interface LegacyOrderLine {
  title: string
  /** The options as the old shop wrote them ("Kırmızı / L"). */
  variant: string | null
  sku: string | null
  quantity: number
  unit_price: string | null
  subtotal: string | null
  total: string
  tax: string | null
}

/** A shipping or fee line. */
export interface LegacyOrderCharge {
  title: string
  total: string
  tax: string | null
}

export interface LegacyOrderCoupon {
  code: string | null
  discount: string
}

export interface LegacyOrderTaxLine {
  label: string
  /** Percent, 0 to 100. */
  rate: number | null
  total: string
}

export interface LegacyOrderRefund {
  at: string | null
  total: string
  reason: string | null
}

/** In the store answer only the notes sent to the customer (`customer: true`). */
export interface LegacyOrderNote {
  at: string | null
  text: string
  customer: boolean
}

export interface LegacyOrderParcel {
  carrier: string | null
  number: string
  /** https only; open with `rel="noopener noreferrer"`. */
  url: string | null
  shipped_at: string | null
}

export interface LegacyOrderInvoice {
  number: string | null
  /** https only; open with `rel="noopener noreferrer"`. */
  url: string | null
  at: string | null
}

export interface LegacyOrderTotals {
  total: string
  subtotal: string | null
  discount_total: string | null
  shipping_total: string | null
  fee_total: string | null
  tax_total: string | null
  refunded_total: string | null
  prices_include_tax: boolean | null
}

/** One row of the list. */
export interface StoreLegacyOrderSummary {
  id: string
  number: string
  placed_at: string
  form: LegacyOrderForm
  status_code: LegacyOrderStatusCode | null
  /** The old platform's own status word (a short-form order's only status). */
  source_status: string | null
  currency_code: string
  total: string
  /** Pieces bought, summed over the lines. */
  item_count: number
}

/** One order whole. */
export interface StoreLegacyOrder extends Omit<StoreLegacyOrderSummary, "total" | "item_count"> {
  totals: LegacyOrderTotals
  payment_method: string | null
  shipping_method: string | null
  customer_note: string | null
  paid_at: string | null
  completed_at: string | null
  billing: LegacyOrderAddress | null
  shipping: LegacyOrderAddress | null
  lines: LegacyOrderLine[]
  shipping_lines: LegacyOrderCharge[]
  fee_lines: LegacyOrderCharge[]
  coupon_lines: LegacyOrderCoupon[]
  tax_lines: LegacyOrderTaxLine[]
  refunds: LegacyOrderRefund[]
  tracking: LegacyOrderParcel[]
  invoice: LegacyOrderInvoice | null
  notes: LegacyOrderNote[]
}

/** The panel's: which platform it came from, and whether its customer was erased (KVKK). */
interface AdminLegacyOrderMarks {
  /** "woocommerce", "shopify", "bundle", … */
  source: string
  /** Erased: shown in its erased form (no addresses, notes, tracking), labelled so. */
  erased: boolean
}

export type AdminLegacyOrderSummary = StoreLegacyOrderSummary & AdminLegacyOrderMarks
/** `notes` holds the shop's own notes too (`customer: false`). */
export type AdminLegacyOrder = StoreLegacyOrder & AdminLegacyOrderMarks

interface LegacyOrderPage<T> {
  legacy_orders: T[]
  count: number
  limit: number
  offset: number
}

export type StoreLegacyOrderListResponse = LegacyOrderPage<StoreLegacyOrderSummary>
export type AdminLegacyOrderListResponse = LegacyOrderPage<AdminLegacyOrderSummary>
export interface StoreLegacyOrderResponse {
  legacy_order: StoreLegacyOrder
}
export interface AdminLegacyOrderResponse {
  legacy_order: AdminLegacyOrder
}

/**
 * Who placed an archive row (`GET /admin/legacy-orders`): the customer it is
 * bound to (`id`, their name and e-mail), else a guest's billing name with no
 * `id`. An erased one (KVKK) names nobody: `name` and `email` are null.
 */
export interface AdminLegacyOrderCustomer {
  id: string | null
  name: string | null
  email: string | null
}

/** A row of the whole archive, across customers (the panel's Siparişler > Önceki platform). */
export type AdminLegacyOrderArchiveRow = AdminLegacyOrderSummary & {
  customer: AdminLegacyOrderCustomer
}

export type AdminLegacyOrderArchiveResponse = LegacyOrderPage<AdminLegacyOrderArchiveRow>

/** `GET /admin/legacy-orders?fields=id`: the ids and the archive's size, nobody in it. */
export type AdminLegacyOrderIdsResponse = LegacyOrderPage<{ id: string }>
