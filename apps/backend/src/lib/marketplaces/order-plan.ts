import type { Capabilities, RemoteOrder, RemoteOrderLine } from "./adapter"
import type { MarketplaceChannelName } from "./types"

/**
 * A marketplace order turned into Medusa's order input (T-P5, adr/0092
 * §2): the marketplace's money as it came, never recomputed. A unit's
 * price before discounts, the seller's and the marketplace's discounts as
 * two line adjustments (never folded into the price), KDV inclusive
 * (adr/0007: TRY prices carry their tax). Pure: the workflow reads the
 * listings and the rates and writes what this returns.
 */

/**
 * The order's metadata key naming its marketplace and order number: what
 * the import wrote, read for its number. Never proof on its own that an
 * order is a marketplace's: a storefront's cart metadata reaches the order
 * too (`isMarketplaceOrder` reads the order's sales channel instead).
 */
export const MARKETPLACE_ORDER_KEY = "marketplace"

/** A line's metadata key naming its marketplace line. */
export const MARKETPLACE_LINE_KEY = "marketplace_line_id"

export interface MarketplaceOrderMark {
  channel: MarketplaceChannelName
  market: string
  remote_order_number: string
}

/** The adjustments' codes: our reports tell the two discounts apart. */
export const SELLER_DISCOUNT_CODE = "MP_SELLER_DISCOUNT"
export const MARKETPLACE_DISCOUNT_CODE = "MP_MARKETPLACE_DISCOUNT"

export interface ListingRef {
  id: string
  variant_id: string
  product_id: string
}

/** What a line shows of its variant (packing slip, invoice; review). */
export interface LineSummary {
  product_title: string | null
  variant_title: string | null
  variant_sku: string | null
  thumbnail: string | null
}

export interface PlannedLine {
  remote: RemoteOrderLine
  listing: ListingRef
  /** Medusa's line, in major units (lira). */
  item: {
    title: string
    variant_id: string
    product_id: string
    quantity: number
    unit_price: number
    is_tax_inclusive: true
    tax_lines: { code: string; rate: number; description: string }[]
    adjustments: { code: string; amount: number; description: string; is_tax_inclusive: true }[]
    metadata: { marketplace_line_id: string }
  } & Partial<LineSummary>
}

export interface OrderPlan {
  lines: PlannedLine[]
  /** Keys no listing of ours carries: the order waits for "elle eşle" (`unmatched_sku`). */
  unmatched: string[]
  /** Kuruş: what our lines add up to, against the marketplace's total. */
  computedTotal: number
  /** Lines whose money cannot be (negative, discounts past the line): no order, `state_conflict` (review O5). */
  invalid: string[]
}

const lira = (kurus: number) => kurus / 100

/** Only the summary fields that hold a value (Medusa keeps a missing one null). */
const summaryOf = (summary: LineSummary | undefined): Partial<LineSummary> =>
  Object.fromEntries(
    Object.entries(summary ?? {}).filter(([, value]) => typeof value === "string" && value !== "")
  )

/** The key an order line is matched by: the listing's frozen remote key (standard §2). */
export function lineKeyOf(
  line: RemoteOrderLine,
  listingKey: Capabilities["listingKey"]
): string | null {
  const key = listingKey === "barcode" ? line.barcode : line.stockCode
  const trimmed = key?.trim()
  return trimmed === undefined || trimmed === "" ? null : trimmed
}

/** Kuruş a line comes to once its discounts are off. */
export const lineNet = (line: RemoteOrderLine): number =>
  line.unitPrice * line.quantity - (line.sellerDiscount ?? 0) - (line.marketplaceDiscount ?? 0)

/**
 * The order's lines across its packages, each once: a split package moves
 * a line to its new package under the same id (adr/0092 §4), so the
 * latest package read decides. A line cancelled before the order is made
 * is not ordered.
 */
export function orderLinesOf(packages: readonly RemoteOrder[]): RemoteOrderLine[] {
  const byId = new Map<string, RemoteOrderLine>()
  const sorted = [...packages].sort(
    (a, b) => (a.updatedAt?.getTime() ?? 0) - (b.updatedAt?.getTime() ?? 0)
  )
  for (const pkg of sorted) {
    for (const line of pkg.lines) {
      byId.set(line.remoteLineId, line)
    }
  }
  return [...byId.values()].filter((line) => !line.cancelled)
}

export function planOrder(input: {
  lines: readonly RemoteOrderLine[]
  listingKey: Capabilities["listingKey"]
  listings: ReadonlyMap<string, ListingRef>
  /** The variant's KDV rate (adr/0007), where the marketplace gives none. */
  vatOf: (variantId: string) => number
  /** The variant's titles, SKU and image for the line; none read, none written. */
  summaryOf?: (variantId: string) => LineSummary
}): OrderPlan {
  const lines: PlannedLine[] = []
  const unmatched: string[] = []
  const invalid: string[] = []
  let computedTotal = 0
  for (const remote of input.lines) {
    if (!moneyHolds(remote)) {
      invalid.push(`#${remote.remoteLineId}`)
      continue
    }
    const key = lineKeyOf(remote, input.listingKey)
    const listing = key ? input.listings.get(key) : undefined
    if (!listing) {
      unmatched.push(key ?? `#${remote.remoteLineId}`)
      continue
    }
    computedTotal += lineNet(remote)
    const rate = remote.vatRate ?? input.vatOf(listing.variant_id)
    const adjustments: PlannedLine["item"]["adjustments"] = []
    if ((remote.sellerDiscount ?? 0) > 0) {
      adjustments.push({
        code: SELLER_DISCOUNT_CODE,
        amount: lira(remote.sellerDiscount ?? 0),
        description: "Satıcı indirimi",
        is_tax_inclusive: true,
      })
    }
    if ((remote.marketplaceDiscount ?? 0) > 0) {
      adjustments.push({
        code: MARKETPLACE_DISCOUNT_CODE,
        amount: lira(remote.marketplaceDiscount ?? 0),
        description: "Pazaryeri indirimi",
        is_tax_inclusive: true,
      })
    }
    lines.push({
      remote,
      listing,
      item: {
        title: remote.title?.trim() ? remote.title.trim() : (key ?? remote.remoteLineId),
        variant_id: listing.variant_id,
        product_id: listing.product_id,
        quantity: remote.quantity,
        unit_price: lira(remote.unitPrice),
        is_tax_inclusive: true,
        tax_lines: [{ code: `KDV${String(rate)}`, rate, description: `KDV %${String(rate)}` }],
        adjustments,
        metadata: { marketplace_line_id: remote.remoteLineId },
        ...summaryOf(input.summaryOf?.(listing.variant_id)),
      },
    })
  }
  return { lines, unmatched, invalid, computedTotal }
}

/** No negative money, and the discounts not past what the line costs (review O5). */
export const moneyHolds = (line: RemoteOrderLine): boolean => {
  const seller = line.sellerDiscount ?? 0
  const marketplace = line.marketplaceDiscount ?? 0
  return (
    line.unitPrice >= 0 &&
    seller >= 0 &&
    marketplace >= 0 &&
    seller + marketplace <= line.unitPrice * line.quantity
  )
}

/** The marketplace's total for the order: its live packages added up (kuruş). */
export function remoteTotalOf(packages: readonly RemoteOrder[]): number {
  const latest = new Map<string, RemoteOrder>()
  for (const pkg of packages) {
    const id = pkg.remotePackageId ?? pkg.remoteOrderNumber
    const seen = latest.get(id)
    if (!seen || (seen.updatedAt?.getTime() ?? 0) <= (pkg.updatedAt?.getTime() ?? 0)) {
      latest.set(id, pkg)
    }
  }
  return [...latest.values()]
    .filter((pkg) => pkg.stage !== "unpacked" && pkg.stage !== "cancelled")
    .reduce((sum, pkg) => sum + pkg.total, 0)
}
