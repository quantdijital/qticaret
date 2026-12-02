import { z } from "@medusajs/framework/zod"
import { SETTLEMENT_TYPES, liraToKurus } from "../settlements"
import type { RemoteSettlement, SettlementType } from "../settlements"
import type { TrendyolApi } from "./client"
import type { TrendyolCredentials } from "./credentials"
import { pageOf, rowsOf } from "./rows"

/**
 * Trendyol's settlement statement (developers.trendyol.com "Cari hesap
 * ekstresi entegrasyonu", entegrator-ozellikleri.md §7.1):
 * `GET /finance/che/sellers/{id}/settlements` with `transactionType` (one a
 * call), `startDate`/`endDate` in epoch ms at most fifteen days apart,
 * `page` from 0 and `size` 500 or 1000. Money in lira (`debt`, `credit`,
 * `commissionAmount`, `sellerRevenue`), turned to kuruş here and nowhere
 * else. A read is whole or thrown: a page that fails fails the window, and
 * the caller stores nothing past its last whole window (review checklist 5).
 *
 * Assumed from the document and to be confirmed on a real account (F16):
 * the field names, the fifteen-day window, `shipmentPackageId` on a row.
 */

export const TRENDYOL_SETTLEMENT_PAGE = 1000
export const TRENDYOL_SETTLEMENT_WINDOW_MS = 15 * 24 * 60 * 60 * 1000
/** A window's pages at most (a million rows): past it the read is refused, not cut. */
const MAX_PAGES = 1000

const money = z.number().min(-1e9).max(1e9)
const epochMs = z.number().int().min(0).max(4_102_444_800_000)
const idText = z.union([z.string().max(64), z.number()]).nullish()

const rowSchema = z.object({
  id: z.union([z.string().min(1).max(128), z.number()]),
  transactionDate: epochMs,
  barcode: z.string().max(255).nullish(),
  transactionType: z.string().max(60),
  debt: money.nullish(),
  credit: money.nullish(),
  commissionRate: z.number().min(0).max(100).nullish(),
  commissionAmount: money.nullish(),
  sellerRevenue: money.nullish(),
  orderNumber: idText,
  shipmentPackageId: idText,
  paymentOrderId: idText,
  paymentDate: epochMs.nullish(),
  currency: z.string().max(8).nullish(),
})

export const trendyolSettlementsSchema = pageOf(TRENDYOL_SETTLEMENT_PAGE)

const textOf = (value: string | number | null | undefined): string | null =>
  value === null || value === undefined || String(value).trim() === "" ? null : String(value)

export function remoteSettlementOfTrendyol(
  row: z.infer<typeof rowSchema>,
  type: SettlementType
): RemoteSettlement {
  return {
    remoteId: String(row.id),
    type,
    orderNumber: textOf(row.orderNumber),
    packageId: textOf(row.shipmentPackageId),
    barcode: textOf(row.barcode),
    transactionAt: new Date(row.transactionDate),
    paymentAt: row.paymentDate ? new Date(row.paymentDate) : null,
    paymentOrderId: textOf(row.paymentOrderId),
    debt: liraToKurus(row.debt ?? 0),
    credit: liraToKurus(row.credit ?? 0),
    commissionRate: row.commissionRate ?? null,
    commissionAmount:
      row.commissionAmount === null || row.commissionAmount === undefined
        ? null
        : liraToKurus(row.commissionAmount),
    sellerRevenue:
      row.sellerRevenue === null || row.sellerRevenue === undefined
        ? null
        : liraToKurus(row.sellerRevenue),
    currency: (row.currency ?? "TRY").toUpperCase(),
  }
}

export function trendyolSettlements(api: TrendyolApi, credentials: TrendyolCredentials) {
  /** Every row of every kind in one window (at most fifteen days), all pages. */
  return async (window: {
    since: Date
    until: Date
  }): Promise<{ rows: RemoteSettlement[]; skipped: number }> => {
    const out: RemoteSettlement[] = []
    let skipped = 0
    for (const type of SETTLEMENT_TYPES) {
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const body = await api.request(credentials, "finance", {
          method: "GET",
          path: ["finance", "che", "sellers", credentials.sellerId, "settlements"],
          query: {
            transactionType: type,
            startDate: window.since.getTime(),
            endDate: window.until.getTime(),
            page,
            size: TRENDYOL_SETTLEMENT_PAGE,
          },
          schema: trendyolSettlementsSchema,
        })
        const checked = rowsOf(rowSchema, body.content)
        skipped += checked.skipped
        out.push(...checked.rows.map((row) => remoteSettlementOfTrendyol(row, type)))
        const pages =
          body.totalPages ?? (body.content.length === TRENDYOL_SETTLEMENT_PAGE ? page + 2 : 1)
        if (page + 1 >= pages) {
          break
        }
        if (page + 1 === MAX_PAGES) {
          throw new Error("trendyol: a settlement window past its page ceiling")
        }
      }
    }
    return { rows: out, skipped }
  }
}
