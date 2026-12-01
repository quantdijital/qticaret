import { z } from "@medusajs/framework/zod"
import type { RemoteOrder } from "../adapter"
import { stageOf } from "../stages"
import type { RemoteId } from "../types"
import type { N11Api } from "./client"
import type { N11Credentials } from "./credentials"

/**
 * N11's order list, read only (developer.n11.com documentation,
 * n11-siparis-entegrasyonu/siparis-listeleme-servisi):
 * `GET /rest/delivery/v1/shipmentPackages`, one row per package.
 * - `startDate`/`endDate` in epoch ms (GMT+3), at most 15 days apart;
 * - `page` from 0, `size` at most 100;
 * - `orderByField=true` sorts by `lastModifiedDate` (the documentation
 *   also writes `orderbyField`; both are sent until a real account says
 *   which, F16);
 * - `status` one per call; left out here, so every status comes;
 * - no orders from before November 2024.
 *
 * The page's envelope and the money and date fields are not written out in
 * the documentation: the schema reads them leniently (`content`, the
 * totals) and is to be confirmed on a real account (F16). Personal data in
 * the answer (the buyer, addresses) is dropped by the schema, never kept.
 */

export const N11_MAX_WINDOW_MS = 15 * 24 * 60 * 60 * 1000
export const N11_PAGE_SIZE = 100
/** Pages followed at most for one window: 100 × 100 packages; more marks it truncated. */
export const N11_MAX_PAGES = 100

const money = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^-?\d+(\.\d+)?$/)
      .max(32)
      .transform(Number),
  ])
  // A sane ceiling: an absurd or infinite amount from upstream is refused, never stored
  .pipe(z.number().min(-1e10).max(1e10))
// Epoch milliseconds between 1970 and 2100
const epochMs = z.number().int().min(0).max(4_102_444_800_000)
const toKurus = (value: number): number => Math.round(value * 100)

const lineSchema = z.object({
  orderLineId: z.union([z.number().int(), z.string().min(1).max(64)]),
  stockCode: z.string().max(255).nullish(),
  barcode: z.string().max(255).nullish(),
  quantity: z.number().int().nonnegative().max(100_000).default(1),
  price: money.nullish(),
})

const packageSchema = z.object({
  // Null for a delivery to a pickup point
  id: z.union([z.number().int(), z.string().min(1).max(64)]).nullish(),
  orderNumber: z.union([z.string().min(1).max(64), z.number().int()]),
  shipmentPackageStatus: z.string().max(40).nullish(),
  status: z.string().max(40).nullish(),
  currencyType: z.string().max(8).nullish(),
  totalAmount: money.nullish(),
  orderDate: epochMs.nullish(),
  lastModifiedDate: epochMs.nullish(),
  lines: z.array(lineSchema).max(1000).default([]),
})

export const packagesPageSchema = z.object({
  content: z.array(packageSchema).max(N11_PAGE_SIZE).default([]),
  totalPages: z.number().int().nonnegative().optional(),
})

type N11Package = z.infer<typeof packageSchema>

const currencyOf = (value: string | null | undefined): string =>
  !value || value === "TL" ? "TRY" : value

export function remoteOrderOf(pkg: N11Package): RemoteOrder {
  const lines = pkg.lines.map((line) => ({
    remoteLineId: String(line.orderLineId),
    barcode: line.barcode ?? null,
    stockCode: line.stockCode ?? null,
    quantity: line.quantity,
    unitPrice: line.price === null || line.price === undefined ? 0 : toKurus(line.price),
  }))
  const changed = pkg.lastModifiedDate ?? null
  return {
    remoteOrderNumber: String(pkg.orderNumber),
    remotePackageId: pkg.id === null || pkg.id === undefined ? null : String(pkg.id),
    remoteStatus: pkg.shipmentPackageStatus ?? pkg.status ?? "unknown",
    stage: stageOf(pkg.shipmentPackageStatus ?? pkg.status),
    currency: currencyOf(pkg.currencyType),
    total:
      pkg.totalAmount === null || pkg.totalAmount === undefined
        ? lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
        : toKurus(pkg.totalAmount),
    createdAt: new Date(pkg.orderDate ?? changed ?? 0),
    updatedAt: changed === null ? null : new Date(changed),
    lines,
  }
}

/** The page a cursor names: the page number, nothing else. */
const pageOf = (cursor: string | undefined): number => {
  if (cursor === undefined) {
    return 0
  }
  if (!/^\d{1,4}$/.test(cursor)) {
    throw new Error("n11: unknown order cursor")
  }
  return Number(cursor)
}

/**
 * One page of the packages that changed in the window. A window longer
 * than N11's 15 days is cut to 15 and answered `truncated` (the job asks
 * again from where it ends); so is a window past `N11_MAX_PAGES`.
 */
export async function fetchN11Orders(
  api: N11Api,
  credentials: N11Credentials,
  window: { since: Date; until: Date; cursor?: string },
  signal?: AbortSignal
): Promise<{ items: RemoteOrder[]; cursor?: string; truncated: boolean }> {
  const page = pageOf(window.cursor)
  const start = window.since.getTime()
  const cut = window.until.getTime() - start > N11_MAX_WINDOW_MS
  const end = cut ? start + N11_MAX_WINDOW_MS : window.until.getTime()
  const body = await api.request(credentials, "orders", {
    method: "GET",
    path: ["rest", "delivery", "v1", "shipmentPackages"],
    query: {
      startDate: start,
      endDate: end,
      page,
      size: N11_PAGE_SIZE,
      orderByField: true,
      orderbyField: true,
      orderByDirection: "ASC",
    },
    schema: packagesPageSchema,
    ...(signal ? { signal } : {}),
  })
  const more =
    body.totalPages === undefined
      ? body.content.length === N11_PAGE_SIZE
      : page + 1 < body.totalPages
  const next = more && page + 1 < N11_MAX_PAGES ? String(page + 1) : undefined
  return {
    items: body.content.map(remoteOrderOf),
    ...(next ? { cursor: next } : {}),
    truncated: cut || (more && next === undefined),
  }
}

/** One order's packages by its number; null when N11 has none. The first package stands for it. */
export async function getN11Order(
  api: N11Api,
  credentials: N11Credentials,
  orderNumber: RemoteId,
  signal?: AbortSignal
): Promise<RemoteOrder | null> {
  const body = await api.request(credentials, "orders", {
    method: "GET",
    path: ["rest", "delivery", "v1", "shipmentPackages"],
    query: { orderNumber, page: 0, size: N11_PAGE_SIZE },
    schema: packagesPageSchema,
    ...(signal ? { signal } : {}),
  })
  const first = body.content.find((pkg) => String(pkg.orderNumber) === orderNumber)
  return first ? remoteOrderOf(first) : null
}
