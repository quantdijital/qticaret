/**
 * The customer's orders from the shop's previous site (adr/0042 §4): a
 * read-only archive in the account, never live orders. The storefront
 * hands them over in words (status, money, dates); a theme draws them and
 * offers nothing to do with them (no return, reorder, invoice request).
 * An order kept in the short form (a file, Shopify) has only its number,
 * date, status, total and lines: the empty parts are null or empty lists,
 * and a theme draws no box for them.
 */

/** One row of the list: its own page under the account. */
export interface AccountLegacyOrderView {
  number: string
  placedAt: string
  /** The status in words; null: the old site kept none. */
  status: string | null
  total: string
  itemCount: number
  path: string
}

/** The orders-list section; absent or null on the account page: no section at all. */
export interface AccountLegacyOrdersView {
  orders: AccountLegacyOrderView[]
  /** How many there are in all. */
  count: number
  /** The same page showing more of them ("Daha fazla göster"); null: all shown. */
  more: string | null
}

export interface LegacyOrderLineView {
  title: string
  /** The options as the old shop wrote them ("Kırmızı / L"). */
  variant: string | null
  quantity: number
  unitPrice: string | null
  total: string
}

export interface LegacyOrderAddressView {
  name: string
  lines: string[]
}

/** A parcel: the carrier's page opens in a new tab (`rel="noopener noreferrer"`), https only. */
export interface LegacyOrderParcelView {
  carrier: string | null
  number: string
  url: string | null
  shippedAt: string | null
}

/** `/hesap/siparisler/onceki/{id}`: one old order whole, read only. */
export interface LegacyOrderPageView {
  number: string
  placedAt: string
  status: string | null
  /** The orders list, where the page leads back. */
  backPath: string
  lines: LegacyOrderLineView[]
  /** Before the total, each already in words (subtotal, discount, shipping, fees, tax). */
  amounts: { label: string; value: string; discount?: boolean }[]
  total: string
  /** Refunded in all; null: nothing refunded. */
  refunded: string | null
  /** Payment and shipping method, when paid, when completed: what the old site kept. */
  facts: { label: string; value: string }[]
  billing: LegacyOrderAddressView | null
  shipping: LegacyOrderAddressView | null
  parcels: LegacyOrderParcelView[]
  /** The invoice's link opens in a new tab (`rel="noopener noreferrer"`), https only. */
  invoice: { number: string | null; at: string | null; url: string | null } | null
  refunds: { at: string | null; total: string; reason: string | null }[]
  /** The notes the shop sent to the customer. */
  notes: { at: string | null; text: string }[]
  /** What the customer wrote with the order. */
  customerNote: string | null
}
