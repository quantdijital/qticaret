import { z } from "@medusajs/framework/zod"
import type { RemoteAddress, RemoteOrder } from "../adapter"
import { stageOf } from "../stages"
import type { RemoteId } from "../types"
import type { TrendyolApi } from "./client"
import type { TrendyolCredentials } from "./credentials"

/**
 * Trendyol's shipment packages, read (T-P5; docs/entegrasyonlar/
 * pazaryeri.md §3): `GET /order/sellers/{id}/orders`, one row per package.
 * - `startDate`/`endDate` in epoch ms, at most two weeks apart, at most a
 *   month back; `page` from 0, `size` at most 200, 10,000 rows a query;
 * - `orderByField=PackageLastModifiedDate`: the window is read by the
 *   package's last change, so an old order's cancel shows (to be confirmed
 *   on a real account, F16: `orderQueryByUpdate`);
 * - no `status`: every status comes, `Awaiting` too where Trendyol lists it
 *   (D, F16).
 *
 * Money: `amount` is a unit's price before discounts, `discount` (the
 * seller's) and `tyDiscount` (Trendyol's) a unit's share, `commission` the
 * line's rate in percent, `vatBaseAmount` its KDV rate (the documentation's
 * samples; F16). The buyer's e-mail, customer id and TCKN are never read:
 * the schema leaves them out. Nothing of the answer is logged.
 */

export const TRENDYOL_ORDER_WINDOW_MS = 14 * 24 * 60 * 60 * 1000
export const TRENDYOL_ORDER_PAGE = 200
/** Trendyol answers at most this many rows for one query: more is `truncated`, the job splits. */
export const TRENDYOL_ORDER_CEILING = 10_000

const money = z.number().min(-1e7).max(1e7)
const epochMs = z.number().int().min(0).max(4_102_444_800_000)
const text = (max: number) => z.string().max(max).nullish()
const toKurus = (lira: number): number => Math.round(lira * 100)
const filled = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === "" ? null : trimmed
}

const addressSchema = z.object({
  firstName: text(200),
  lastName: text(200),
  company: text(300),
  address1: text(1000),
  address2: text(1000),
  fullAddress: text(2000),
  city: text(200),
  district: text(200),
  postalCode: text(20),
  countryCode: text(4),
  phone: text(40),
})

const lineSchema = z.object({
  id: z.union([z.number().int(), z.string().min(1).max(64)]),
  quantity: z.number().int().min(1).max(100_000),
  barcode: text(255),
  merchantSku: text(255),
  productName: text(500),
  amount: money,
  discount: money.nullish(),
  tyDiscount: money.nullish(),
  commission: z.number().min(0).max(100).nullish(),
  vatBaseAmount: z.number().min(0).max(100).nullish(),
  orderLineItemStatusName: text(40),
})

const packageSchema = z.object({
  id: z.union([z.number().int(), z.string().min(1).max(64)]),
  orderNumber: z.union([z.string().min(1).max(64), z.number().int()]),
  status: text(40),
  shipmentPackageStatus: text(40),
  currencyCode: text(8),
  totalPrice: money.nullish(),
  orderDate: epochMs.nullish(),
  lastModifiedDate: epochMs.nullish(),
  agreedDeliveryDate: epochMs.nullish(),
  cargoTrackingNumber: z.union([z.string().max(100), z.number()]).nullish(),
  cargoProviderName: text(100),
  commercial: z.boolean().nullish(),
  shipmentAddress: addressSchema.nullish(),
  invoiceAddress: addressSchema.nullish(),
  lines: z.array(lineSchema).max(1000).default([]),
})

export const trendyolPackagesSchema = z.object({
  content: z.array(packageSchema).max(TRENDYOL_ORDER_PAGE).default([]),
  totalElements: z.number().int().nonnegative().optional(),
  totalPages: z.number().int().nonnegative().optional(),
})

type TrendyolPackage = z.infer<typeof packageSchema>
type TrendyolAddress = z.infer<typeof addressSchema>

const CLOSED_LINE = /^(cancelled|unsupplied|returned)$/i

function addressOf(row: TrendyolAddress | null | undefined): RemoteAddress | null {
  if (!row) {
    return null
  }
  return {
    firstName: row.firstName?.trim() ?? "",
    lastName: row.lastName?.trim() ?? "",
    company: filled(row.company),
    line1: (row.address1 ?? row.fullAddress ?? "").trim(),
    line2: filled(row.address2),
    city: row.city?.trim() ?? "",
    district: filled(row.district),
    postalCode: filled(row.postalCode),
    countryCode: (row.countryCode ?? "TR").toLowerCase(),
    phone: filled(row.phone),
  }
}

export function remoteOrderOfTrendyol(pkg: TrendyolPackage): RemoteOrder {
  const lines = pkg.lines.map((line) => {
    const net = toKurus(line.amount - (line.discount ?? 0) - (line.tyDiscount ?? 0)) * line.quantity
    const rate = line.commission ?? null
    return {
      remoteLineId: String(line.id),
      barcode: line.barcode ?? null,
      stockCode: line.merchantSku ?? null,
      quantity: line.quantity,
      unitPrice: toKurus(line.amount),
      title: line.productName ?? null,
      sellerDiscount: toKurus(line.discount ?? 0) * line.quantity,
      marketplaceDiscount: toKurus(line.tyDiscount ?? 0) * line.quantity,
      commissionRate: rate,
      commissionAmount: rate === null ? null : Math.round((net * rate) / 100),
      vatRate: line.vatBaseAmount ?? null,
      cancelled: CLOSED_LINE.test(line.orderLineItemStatusName ?? ""),
    }
  })
  const word = pkg.shipmentPackageStatus ?? pkg.status ?? "unknown"
  const changed = pkg.lastModifiedDate ?? null
  const tracking = pkg.cargoTrackingNumber
  return {
    remoteOrderNumber: String(pkg.orderNumber),
    remotePackageId: String(pkg.id),
    remoteStatus: word,
    stage: stageOf(word),
    currency: !pkg.currencyCode || pkg.currencyCode === "TL" ? "TRY" : pkg.currencyCode,
    total:
      pkg.totalPrice === null || pkg.totalPrice === undefined
        ? lines.reduce(
            (sum, line) =>
              sum + line.unitPrice * line.quantity - line.sellerDiscount - line.marketplaceDiscount,
            0
          )
        : toKurus(pkg.totalPrice),
    createdAt: new Date(pkg.orderDate ?? changed ?? 0),
    updatedAt: changed === null ? null : new Date(changed),
    lines,
    shippingAddress: addressOf(pkg.shipmentAddress),
    billingAddress: addressOf(pkg.invoiceAddress),
    buyerKind: pkg.commercial ? "corporate" : "individual",
    shipBy: pkg.agreedDeliveryDate ? new Date(pkg.agreedDeliveryDate) : null,
    trackingNumber: tracking === null || tracking === undefined ? null : String(tracking),
    carrierName: filled(pkg.cargoProviderName),
  }
}

const pageOf = (cursor: string | undefined): number => {
  if (cursor === undefined) {
    return 0
  }
  if (!/^\d{1,3}$/.test(cursor)) {
    throw new Error("trendyol: unknown order cursor")
  }
  return Number(cursor)
}

export function trendyolOrders(api: TrendyolApi, credentials: TrendyolCredentials) {
  const path = ["order", "sellers", credentials.sellerId, "orders"]

  /**
   * One page of the packages changed in the window. A window over two
   * weeks is cut to two and answered `truncated`; so is one past
   * Trendyol's 10,000 rows (the job asks again from where it ends).
   */
  async function fetchOrders(window: {
    since: Date
    until: Date
    cursor?: string
  }): Promise<{ items: RemoteOrder[]; cursor?: string; truncated: boolean }> {
    const page = pageOf(window.cursor)
    const start = window.since.getTime()
    const cut = window.until.getTime() - start > TRENDYOL_ORDER_WINDOW_MS
    const end = cut ? start + TRENDYOL_ORDER_WINDOW_MS : window.until.getTime()
    const body = await api.request(credentials, "orders", {
      method: "GET",
      path,
      query: {
        startDate: start,
        endDate: end,
        page,
        size: TRENDYOL_ORDER_PAGE,
        orderByField: "PackageLastModifiedDate",
        orderByDirection: "ASC",
      },
      schema: trendyolPackagesSchema,
    })
    const pages = body.totalPages ?? (body.content.length === TRENDYOL_ORDER_PAGE ? page + 2 : 1)
    const reachable = TRENDYOL_ORDER_CEILING / TRENDYOL_ORDER_PAGE
    const more = page + 1 < pages
    const next = more && page + 1 < reachable ? String(page + 1) : undefined
    return {
      items: body.content.map(remoteOrderOfTrendyol),
      ...(next ? { cursor: next } : {}),
      truncated: cut || (more && next === undefined),
    }
  }

  /** An order's packages by its number, latest changed first (a split read whole). */
  async function getOrderPackages(orderNumber: RemoteId): Promise<RemoteOrder[]> {
    const body = await api.request(credentials, "orders", {
      method: "GET",
      path,
      query: { orderNumber, page: 0, size: TRENDYOL_ORDER_PAGE },
      schema: trendyolPackagesSchema,
    })
    return body.content
      .filter((pkg) => String(pkg.orderNumber) === orderNumber)
      .map(remoteOrderOfTrendyol)
      .sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0))
  }

  /** The latest changed package stands for the order; null when none. */
  async function getOrder(orderNumber: RemoteId): Promise<RemoteOrder | null> {
    return (await getOrderPackages(orderNumber))[0] ?? null
  }

  return { fetchOrders, getOrder, getOrderPackages }
}
