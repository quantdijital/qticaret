import { z } from "@medusajs/framework/zod"
import type {
  RemoteProductPage,
  RemoteProductQuery,
  RemoteProductRow,
  RemoteProductState,
} from "../import/types"
import type { TrendyolApi } from "./client"
import type { TrendyolCredentials } from "./credentials"

/**
 * The seller's own products read from Trendyol for the import (adr/0092
 * Ek 2026-12-03): `GET product/sellers/{id}/products` (filterProducts), a
 * page at a time, one row a variant, grouped later by `productMainId`.
 *
 * The field names are the filterProducts answer's as the T-P3 listings
 * read them (`barcode`, `productMainId`, `approved`, `rejected`,
 * `archived`, `onSale`, `quantity`, `salePrice`) and, for the rest
 * (`stockCode`, `description`, `brand`, `brandId`, `categoryName`,
 * `pimCategoryId`, `images[].url`, `attributes[]`, `listPrice`,
 * `vatRate`, `locked`, `dimensionalWeight`, `color`, `size`,
 * `productContentId`): F16: gerçek hesapla doğrulanacak. Every remote
 * string is cut to a length, every number checked; a row that does not
 * read is counted (`skipped`), never guessed.
 */

const PAGE_SIZE = 100
/** filterProducts' page size ceiling (F16: gerçek hesapla doğrulanacak). */
const PAGE_SIZE_MAX = 200
/** The highest price kept, lira (10,000,000 ₺; `PRICE_MAX_KURUS`). */
const LIRA_MAX = 10_000_000

/** A remote text cut to `max`; blank reads as none. */
const text = (max: number) =>
  z
    .union([z.string(), z.number()])
    .nullish()
    .transform((value) => {
      const cut = value === null || value === undefined ? "" : String(value).trim().slice(0, max)
      return cut === "" ? null : cut
    })
const lira = z.number().min(0).max(LIRA_MAX).nullish()

/** The axes Trendyol keeps as attributes; the rest are descriptive (F16: gerçek hesapla doğrulanacak). */
const AXES = new Set(["beden", "renk", "numara", "boyut", "ebat", "boyut/ebat", "hacim", "uzunluk"])

const attributeSchema = z.object({
  attributeId: z.union([z.number(), z.string()]).nullish(),
  attributeName: text(120),
  attributeValue: text(250),
})

export const trendyolProductSchema = z.object({
  id: z.union([z.string().max(64), z.number()]).nullish(),
  productContentId: z.union([z.string().max(64), z.number()]).nullish(),
  barcode: text(100),
  stockCode: text(100),
  productMainId: text(100),
  title: text(500),
  description: text(30_000),
  brand: text(200),
  brandId: z.union([z.number(), z.string().max(64)]).nullish(),
  categoryName: text(200),
  pimCategoryId: z.union([z.number(), z.string().max(64)]).nullish(),
  images: z
    .array(z.object({ url: z.string().max(2000) }))
    .max(30)
    .default([]),
  attributes: z.array(attributeSchema).max(100).default([]),
  color: text(120),
  size: text(120),
  approved: z.boolean().default(false),
  rejected: z.boolean().default(false),
  archived: z.boolean().default(false),
  locked: z.boolean().default(false),
  onSale: z.boolean().default(false),
  quantity: z.number().int().min(0).max(1_000_000).nullish(),
  salePrice: lira,
  listPrice: lira,
  vatRate: z.number().min(0).max(100).nullish(),
  dimensionalWeight: z.number().min(0).max(100_000).nullish(),
})
export type TrendyolProduct = z.infer<typeof trendyolProductSchema>

const pageSchema = z.object({
  page: z.number().int().default(0),
  totalPages: z.number().int().min(0).default(0),
  content: z.array(z.unknown()).max(1000).default([]),
})

const kurus = (value: number | null | undefined) =>
  value === null || value === undefined ? null : Math.round(value * 100)

const idText = (value: string | number | null | undefined) =>
  value === null || value === undefined || String(value).trim() === "" ? null : String(value)

const isWebUrl = (url: string) => /^https?:\/\//i.test(url.trim())

export function trendyolStateOf(row: TrendyolProduct): RemoteProductState {
  if (row.archived) return "archived"
  if (row.locked) return "locked"
  if (row.rejected) return "rejected"
  if (!row.approved) return "pending"
  return row.onSale ? "on_sale" : "off_sale"
}

/** One filterProducts line as the import's row; null when it has no key to group by. */
export function trendyolProductRow(row: TrendyolProduct): RemoteProductRow | null {
  const barcode = row.barcode ?? null
  const stockCode = row.stockCode ?? null
  const groupKey = row.productMainId ?? barcode ?? stockCode
  if (!groupKey) {
    return null
  }
  const options: Record<string, string> = {}
  const attributes: Record<string, string> = {}
  for (const attribute of row.attributes) {
    const name = attribute.attributeName ?? ""
    const value = attribute.attributeValue ?? ""
    if (name === "" || value === "") continue
    if (AXES.has(name.toLocaleLowerCase("tr"))) {
      options[name] = value
    } else {
      attributes[name] = value
    }
  }
  if (row.color && !Object.keys(options).some((key) => key.toLocaleLowerCase("tr") === "renk")) {
    options["Renk"] = row.color
  }
  if (row.size && !Object.keys(options).some((key) => key.toLocaleLowerCase("tr") === "beden")) {
    options["Beden"] = row.size
  }
  return {
    groupKey,
    listingKey: barcode,
    barcode,
    stockCode,
    remoteListingId: idText(row.id),
    title: row.title ?? "",
    description: row.description ?? null,
    brand: row.brand ? { id: idText(row.brandId), name: row.brand } : null,
    category:
      row.pimCategoryId !== null && row.pimCategoryId !== undefined
        ? { id: idText(row.pimCategoryId), name: row.categoryName ?? null }
        : row.categoryName
          ? { id: null, name: row.categoryName }
          : null,
    options,
    attributes,
    images: row.images.map((image) => image.url.trim()).filter(isWebUrl),
    quantity: row.quantity ?? 0,
    salePrice: kurus(row.salePrice),
    listPrice: kurus(row.listPrice),
    vatRate: row.vatRate ?? null,
    state: trendyolStateOf(row),
    dimensionalWeight: row.dimensionalWeight ?? null,
  }
}

/** One page of the seller's products; the cursor is the next page's number. */
export async function readTrendyolProducts(
  api: TrendyolApi,
  credentials: TrendyolCredentials,
  query: RemoteProductQuery
): Promise<RemoteProductPage> {
  if (query.cursor !== undefined && !/^\d{1,5}$/.test(query.cursor)) {
    throw new Error("trendyol: unknown product cursor")
  }
  const page = Number(query.cursor ?? "0")
  const size = Math.min(PAGE_SIZE_MAX, Math.max(1, query.size ?? PAGE_SIZE))
  const body = await api.request(credentials, "product_read", {
    method: "GET",
    path: ["product", "sellers", credentials.sellerId, "products"],
    query: {
      page: String(page),
      size: String(size),
      ...(query.archived ? {} : { archived: "false" }),
    },
    schema: pageSchema,
  })
  let skipped = 0
  const rows: RemoteProductRow[] = []
  for (const raw of body.content) {
    const parsed = trendyolProductSchema.safeParse(raw)
    const row = parsed.success ? trendyolProductRow(parsed.data) : null
    if (row) {
      rows.push(row)
    } else {
      skipped += 1
    }
  }
  const next = page + 1 < body.totalPages ? String(page + 1) : undefined
  return { rows, skipped, ...(next ? { cursor: next } : {}) }
}
