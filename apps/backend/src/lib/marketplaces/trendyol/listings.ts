import { z } from "@medusajs/framework/zod"
import type { Page, RemoteListingState, RemoteListingStatus } from "../adapter"
import type { MarketplaceIssue } from "../issues"
import type { BatchPoll, ListingPayload, SubmitResult } from "../listing"
import type { ListingRules } from "../listing-build"
import type { RemoteValue } from "../types"
import type { TrendyolApi } from "./client"
import type { TrendyolCredentials } from "./credentials"

/**
 * Trendyol's product V2 calls (docs/entegrasyonlar/pazaryeri.md §3, T-P3):
 * a batch of new listings or of content updates (two endpoints), the
 * batch's result (kept four hours), the seller's listings read by barcode
 * or a page at a time, the brands by name. Turned into the shared shapes
 * (`../listing.ts`, `../adapter.ts`) here; Trendyol's reasons are kept as
 * they came. Paths and fields from the official document (2026-12-01); the
 * update's path, the "document asked" wording and the origin field are to
 * be confirmed on a real account (D, F16).
 */

/** Trendyol's acceptance (pre-send, `buildListing`). Image limits: 8 images, 5 MB (D). */
export const TRENDYOL_LISTING_RULES: Readonly<ListingRules> = Object.freeze({
  minImages: 1,
  maxImages: 8,
  titleMax: 100,
  descriptionMax: 30_000,
  maxImageBytes: 5 * 1024 * 1024,
  minImageSide: 500,
  // Trendyol's changelog: the origin country is mandatory from 16 December 2026
  originCountryRequiredFrom: new Date("2026-12-16T00:00:00+03:00"),
  brandRequired: true,
  cargoCompanyRequired: true,
})

const PAGE_SIZE = 100

/** Keys read one by one up to this many; past it the listings are paged through (review O1). */
export const KEY_READS_MAX = 10

/** Pages a key scan reads at most (20,000 listings); a key not found by then is treated as new. */
const KEY_SCAN_PAGES = 200
const lira = (kurus: number) => Math.round(kurus) / 100
const numeric = (id: string) => Number(id)

/** One line as Trendyol's body takes it; a new listing carries price and stock too. */
export function trendyolItem(item: ListingPayload): Record<string, unknown> {
  const body: Record<string, unknown> = {
    barcode: item.key,
    title: item.title,
    productMainId: item.groupId,
    brandId: item.brandId === null ? null : numeric(item.brandId),
    categoryId: numeric(item.categoryId),
    stockCode: item.stockCode,
    dimensionalWeight: item.dimensionalWeight,
    description: item.description,
    currencyType: item.currency,
    vatRate: item.vatRate,
    images: item.images.map((url) => ({ url })),
    attributes: item.attributes.map((attribute) =>
      attribute.valueId !== undefined
        ? { attributeId: numeric(attribute.id), attributeValueId: numeric(attribute.valueId) }
        : { attributeId: numeric(attribute.id), customAttributeValue: attribute.text ?? "" }
    ),
  }
  if (item.cargoCompanyId !== null) {
    body["cargoCompanyId"] = numeric(item.cargoCompanyId)
  }
  if (item.op === "create") {
    body["quantity"] = item.quantity ?? 0
    body["salePrice"] = lira(item.salePrice ?? 0)
    body["listPrice"] = lira(item.listPrice ?? item.salePrice ?? 0)
  }
  return body
}

const submitSchema = z.object({ batchRequestId: z.string().min(1).max(100) })

const batchSchema = z.object({
  status: z.string().max(40).optional(),
  items: z
    .array(
      z.object({
        requestItem: z
          .object({
            barcode: z.string().max(100).optional(),
            product: z.object({ barcode: z.string().max(100).optional() }).optional(),
          })
          .optional(),
        status: z.string().max(40),
        failureReasons: z.array(z.string().max(2000)).max(50).default([]),
      })
    )
    .max(1000)
    .default([]),
})

const DOCUMENT = /belge|document/i

/** A failed line's reasons, each as Trendyol wrote it; one issue per code. */
export function reasonsIssue(reasons: readonly string[]): MarketplaceIssue {
  const text = reasons.join("\n")
  return {
    code: DOCUMENT.test(text) ? "needs_document" : "rejected",
    transient: false,
    text,
    severity: "error",
  }
}

const listingSchema = z.object({
  barcode: z.string().max(100),
  id: z.union([z.string(), z.number()]).nullish(),
  productMainId: z.string().max(100).nullish(),
  title: z.string().max(500).nullish(),
  approved: z.boolean().default(false),
  rejected: z.boolean().default(false),
  archived: z.boolean().default(false),
  onSale: z.boolean().default(false),
  quantity: z.number().nullish(),
  salePrice: z.number().nullish(),
  rejectReasonDetails: z
    .array(
      z.object({
        rejectReason: z.string().max(2000).nullish(),
        rejectReasonDetail: z.string().max(2000).nullish(),
      })
    )
    .max(50)
    .default([]),
})

const pageSchema = z.object({
  page: z.number().int().default(0),
  totalPages: z.number().int().default(0),
  content: z.array(listingSchema).max(1000).default([]),
})

export function remoteStateOf(row: z.infer<typeof listingSchema>): RemoteListingState {
  const reasons = row.rejectReasonDetails
    .map((detail) => [detail.rejectReason, detail.rejectReasonDetail].filter(Boolean).join(": "))
    .filter((reason) => reason !== "")
  const status: RemoteListingStatus = row.rejected
    ? DOCUMENT.test(reasons.join("\n"))
      ? "needs_document"
      : "rejected"
    : !row.approved
      ? "pending"
      : row.onSale
        ? "on_sale"
        : "off_sale"
  return {
    key: row.barcode,
    remoteListingId: row.id === null || row.id === undefined ? null : String(row.id),
    remoteGroupId: row.productMainId ?? null,
    status,
    onSale: row.onSale && !row.archived,
    stock: row.quantity ?? null,
    price:
      row.salePrice === null || row.salePrice === undefined
        ? null
        : Math.round(row.salePrice * 100),
    currency: "TRY",
    reasons,
    title: row.title ?? null,
  }
}

const brandsSchema = z.array(z.object({ id: z.number().int(), name: z.string().max(300) })).max(500)

export function trendyolListings(api: TrendyolApi, credentials: TrendyolCredentials) {
  const products = ["product", "sellers", credentials.sellerId]

  async function push(items: ListingPayload[]): Promise<SubmitResult> {
    const ops = new Set(items.map((item) => item.op))
    if (ops.size !== 1 || items.length > 1000) {
      throw new Error("trendyol: one op and at most 1000 lines a batch")
    }
    const create = ops.has("create")
    const body = await api.request(credentials, "product_write", {
      method: create ? "POST" : "PUT",
      path: [...products, "v2", "products"],
      json: { items: items.map(trendyolItem) },
      schema: submitSchema,
    })
    return { ref: body.batchRequestId }
  }

  async function poll(ref: string): Promise<BatchPoll> {
    const body = await api.request(credentials, "product_read", {
      method: "GET",
      path: [...products, "products", "batch-requests", ref],
      schema: batchSchema,
    })
    const done = body.status?.toUpperCase() !== "IN_PROGRESS"
    return {
      done,
      items: body.items.flatMap((item) => {
        const key = item.requestItem?.barcode ?? item.requestItem?.product?.barcode
        if (!key) {
          return []
        }
        const ok = item.status.toUpperCase() === "SUCCESS"
        return [{ key, ok, issues: ok ? [] : [reasonsIssue(item.failureReasons)] }]
      }),
    }
  }

  const readPage = (query: Record<string, string>) =>
    api.request(credentials, "product_read", {
      method: "GET",
      path: [...products, "products"],
      query,
      schema: pageSchema,
    })

  /** Few keys: one filtered read each. More: the listings paged through, matched here, until all are found. */
  async function readKeys(
    keys: readonly string[],
    beat: () => Promise<void>
  ): Promise<Page<RemoteListingState>> {
    const wanted = new Set(keys)
    const items: RemoteListingState[] = []
    if (wanted.size <= KEY_READS_MAX) {
      for (const key of wanted) {
        const body = await readPage({ barcode: key, page: "0", size: "1" })
        items.push(...body.content.filter((row) => row.barcode === key).map(remoteStateOf))
      }
      await beat()
      return { items }
    }
    for (let page = 0; page < KEY_SCAN_PAGES && wanted.size > 0; page++) {
      const body = await readPage({ page: String(page), size: String(PAGE_SIZE) })
      for (const row of body.content) {
        if (wanted.delete(row.barcode)) {
          items.push(remoteStateOf(row))
        }
      }
      await beat()
      if (page + 1 >= body.totalPages) {
        break
      }
    }
    return { items }
  }

  async function read(query: {
    keys?: string[]
    status?: RemoteListingStatus
    cursor?: string
    beat?: () => Promise<void>
  }): Promise<Page<RemoteListingState>> {
    if (query.keys) {
      return readKeys(query.keys, query.beat ?? (() => Promise.resolve()))
    }
    const page = Number(query.cursor ?? "0")
    const filter: Record<string, string> =
      query.status === "pending"
        ? { approved: "false" }
        : query.status === "rejected"
          ? { rejected: "true" }
          : {}
    const body = await readPage({ ...filter, page: String(page), size: String(PAGE_SIZE) })
    const next = page + 1 < body.totalPages ? String(page + 1) : undefined
    return { items: body.content.map(remoteStateOf), ...(next ? { cursor: next } : {}) }
  }

  async function brands(name: string): Promise<RemoteValue[]> {
    const body = await api.request(credentials, "catalog", {
      method: "GET",
      path: ["product", "brands", "by-name"],
      query: { name },
      schema: brandsSchema,
    })
    return body.slice(0, 50).map((brand) => ({ id: String(brand.id), name: brand.name }))
  }

  return { push, poll, read, brands }
}
