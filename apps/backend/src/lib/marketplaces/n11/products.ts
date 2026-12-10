import { z } from "@medusajs/framework/zod"
import type {
  RemoteProductPage,
  RemoteProductQuery,
  RemoteProductRow,
  RemoteProductState,
} from "../import/types"
import { N11_BRAND_ATTRIBUTE_ID } from "./catalog"
import type { N11Api } from "./client"
import type { N11Credentials } from "./credentials"

/**
 * The seller's own products read from N11 for the import (adr/0092 Ek
 * 2026-12-03), REST only: `GET ms/product-query` (satıcı ürün sorgulama),
 * size ≤ 250, one row a SKU, grouped by `productMainId` (a SKU without one
 * is its own product). N11's listing key is the stock code.
 *
 * `stockCode`, `productMainId`, `title`, `status`/`productStatus`,
 * `quantity`, `salePrice` are the T-P3 reads' fields; `barcode`,
 * `description`, `listPrice`, `vatRate`, `categoryId`, `categoryName`,
 * `images[].url`, `attributes[].{id,name,value,customValue}` and the brand
 * as attribute 1: F16: gerçek hesapla doğrulanacak. Remote strings cut,
 * numbers checked, a row that does not read counted, never guessed.
 */

const QUERY_SIZE = 250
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

/** N11's variant axes among its attributes (F16: gerçek hesapla doğrulanacak). */
const AXES = new Set(["beden", "renk", "numara", "boyut", "ebat", "hacim", "uzunluk"])

const attributeSchema = z.object({
  id: z.union([z.number(), z.string().max(64)]).nullish(),
  name: text(120),
  attributeName: text(120),
  value: text(250),
  customValue: text(250),
})

export const n11ProductSchema = z.object({
  n11ProductId: z.union([z.number(), z.string().max(64)]).nullish(),
  id: z.union([z.number(), z.string().max(64)]).nullish(),
  stockCode: text(100),
  barcode: text(100),
  productMainId: text(100),
  title: text(500),
  description: text(30_000),
  status: text(40),
  productStatus: text(40),
  quantity: z.number().int().min(0).max(1_000_000).nullish(),
  salePrice: lira,
  listPrice: lira,
  vatRate: z.number().min(0).max(100).nullish(),
  categoryId: z.union([z.number(), z.string().max(64)]).nullish(),
  categoryName: text(200),
  images: z
    .array(z.union([z.object({ url: z.string().max(2000) }), z.string().max(2000)]))
    .max(30)
    .default([]),
  attributes: z.array(attributeSchema).max(100).default([]),
})
export type N11Product = z.infer<typeof n11ProductSchema>

const pageSchema = z.object({
  content: z.array(z.unknown()).max(QUERY_SIZE).default([]),
  totalPages: z.number().int().nonnegative().default(0),
})

const STATES: Readonly<Record<string, RemoteProductState>> = {
  active: "on_sale",
  suspended: "off_sale",
  unlisted: "off_sale",
  incatalogapproval: "pending",
  inapproval: "pending",
  catalogrejected: "rejected",
  prohibited: "rejected",
  deleted: "archived",
}

const kurus = (value: number | null | undefined) =>
  value === null || value === undefined ? null : Math.round(value * 100)

const idText = (value: string | number | null | undefined) =>
  value === null || value === undefined || String(value).trim() === "" ? null : String(value)

const isWebUrl = (url: string) => /^https?:\/\//i.test(url.trim())

/** One product-query line as the import's row; null without a stock code (N11's key). */
export function n11ProductRow(row: N11Product): RemoteProductRow | null {
  const stockCode = row.stockCode ?? null
  if (!stockCode) {
    return null
  }
  const options: Record<string, string> = {}
  const attributes: Record<string, string> = {}
  let brand: string | null = null
  for (const attribute of row.attributes) {
    const name = attribute.name ?? attribute.attributeName ?? ""
    const value = attribute.value ?? attribute.customValue ?? ""
    if (value === "") continue
    if (
      idText(attribute.id) === N11_BRAND_ATTRIBUTE_ID ||
      name.toLocaleLowerCase("tr") === "marka"
    ) {
      brand = value
      continue
    }
    if (name === "") continue
    ;(AXES.has(name.toLocaleLowerCase("tr")) ? options : attributes)[name] = value
  }
  const word = (row.status ?? row.productStatus ?? "").toLowerCase()
  return {
    groupKey: row.productMainId ?? stockCode,
    listingKey: stockCode,
    barcode: row.barcode ?? null,
    stockCode,
    remoteListingId: idText(row.n11ProductId ?? row.id),
    title: row.title ?? "",
    description: row.description ?? null,
    brand: brand ? { id: null, name: brand } : null,
    category:
      row.categoryId !== null && row.categoryId !== undefined
        ? { id: idText(row.categoryId), name: row.categoryName ?? null }
        : null,
    options,
    attributes,
    images: row.images
      .map((image) => (typeof image === "string" ? image : image.url).trim())
      .filter(isWebUrl),
    quantity: row.quantity ?? 0,
    salePrice: kurus(row.salePrice),
    listPrice: kurus(row.listPrice),
    vatRate: row.vatRate ?? null,
    state: STATES[word] ?? "unknown",
    dimensionalWeight: null,
  }
}

/** One page of the seller's SKUs; the cursor is the next page's number. */
export async function readN11Products(
  api: N11Api,
  credentials: N11Credentials,
  query: RemoteProductQuery
): Promise<RemoteProductPage> {
  if (query.cursor !== undefined && !/^\d{1,5}$/.test(query.cursor)) {
    throw new Error("n11: unknown product cursor")
  }
  const page = Number(query.cursor ?? "0")
  const size = Math.min(QUERY_SIZE, Math.max(1, query.size ?? QUERY_SIZE))
  const body = await api.request(credentials, "products", {
    method: "GET",
    path: ["ms", "product-query"],
    query: { page: String(page), size: String(size) },
    schema: pageSchema,
  })
  let skipped = 0
  const rows: RemoteProductRow[] = []
  for (const raw of body.content) {
    const parsed = n11ProductSchema.safeParse(raw)
    const row = parsed.success ? n11ProductRow(parsed.data) : null
    // N11 lists deleted SKUs only when asked (F16): an archived one is left out unless wanted
    if (row && (query.archived === true || row.state !== "archived")) {
      rows.push(row)
    } else if (!row) {
      skipped += 1
    }
  }
  const next = page + 1 < body.totalPages ? String(page + 1) : undefined
  return { rows, skipped, ...(next ? { cursor: next } : {}) }
}
