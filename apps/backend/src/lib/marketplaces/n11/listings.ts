import { z } from "@medusajs/framework/zod"
import { ProviderError } from "../../errors"
import type { Page, RemoteListingState, RemoteListingStatus } from "../adapter"
import type { ListingPayload, SubmitResult } from "../listing"
import type { ListingRules } from "../listing-build"
import type { N11Api } from "./client"
import type { N11Credentials, N11ListingDefaults } from "./credentials"
import { N11_BRAND_ATTRIBUTE_ID } from "./catalog"
import { N11_INTEGRATOR, n11Lira, taskRejected, taskSchema } from "./tasks"

/**
 * N11's product calls over REST (developer.n11.com, n11-marketplace-
 * entegrasyonu; docs/entegrasyonlar/pazaryeri-standardi.md §1):
 * - `POST /ms/product/tasks/product-create` and `.../product-update`: a
 *   task of at most 1000 SKUs, `{ payload: { integrator, skus } }`;
 * - the task's result: `POST /ms/product/task-details/page-query`
 *   (`tasks.ts`, shared with the price-stock task);
 * - `GET /ms/product-query`: the seller's products (size ≤ 250, page from
 *   0, one `stockCode` a call).
 *
 * The listing's key is the shared one (our barcode); it is sent as N11's
 * `stockCode`, the field N11 matches stock, price, updates and order lines
 * on, and as the `barcode` too (a catalogue match). An update takes no
 * title, image or category (N11 changes those only through its own
 * approval). Field names of the task detail and the product query's answer
 * are not all written out in the document: read leniently, F16.
 */

export const N11_LISTING_RULES: Readonly<ListingRules> = Object.freeze({
  minImages: 1,
  // The document gives no count; kept to what Trendyol takes until a real account says (F16)
  maxImages: 8,
  titleMax: 255,
  descriptionMax: 30_000,
  maxImageBytes: 10 * 1024 * 1024,
  minImageSide: null,
  originCountryRequiredFrom: null,
  // The brand is attribute 1 (free text), checked as a required attribute
  brandRequired: false,
  // N11 takes the account's shipment template by name (the connection's settings)
  cargoCompanyRequired: false,
})

const QUERY_SIZE = 250
/** Keys read one by one up to this many; more are paged through (one stock code a query). */
export const N11_KEY_READS_MAX = 10
const KEY_SCAN_PAGES = 80

const attributesOf = (item: ListingPayload) => {
  const out = item.attributes.map((attribute) =>
    attribute.valueId !== undefined
      ? { id: Number(attribute.id), valueId: Number(attribute.valueId), customValue: null }
      : { id: Number(attribute.id), valueId: null, customValue: attribute.text ?? "" }
  )
  // The brand is N11's attribute 1: our brand's name when the category map left it out
  if (!out.some((each) => String(each.id) === N11_BRAND_ATTRIBUTE_ID) && item.brandName) {
    out.push({ id: Number(N11_BRAND_ATTRIBUTE_ID), valueId: null, customValue: item.brandName })
  }
  return out
}

/** One SKU as N11's create or update takes it; a new one carries its price and stock. */
export function n11Sku(
  item: ListingPayload,
  defaults: N11ListingDefaults
): Record<string, unknown> {
  const shared = {
    stockCode: item.key,
    productMainId: item.groupId,
    preparingDay: defaults.preparingDays,
    shipmentTemplate: defaults.shipmentTemplate,
    description: item.description,
    vatRate: item.vatRate,
    attributes: attributesOf(item),
  }
  if (item.op === "update") {
    return shared
  }
  const sale = item.salePrice ?? 0
  return {
    ...shared,
    title: item.title,
    categoryId: Number(item.categoryId),
    barcode: item.key,
    images: item.images.map((url, index) => ({ url, order: index + 1 })),
    quantity: item.quantity ?? 0,
    salePrice: n11Lira(sale),
    listPrice: n11Lira(Math.max(item.listPrice ?? sale, sale)),
    currencyType: "TL",
  }
}

const productSchema = z.object({
  n11ProductId: z.union([z.number().int(), z.string().max(64)]).nullish(),
  id: z.union([z.number().int(), z.string().max(64)]).nullish(),
  stockCode: z.string().max(255),
  productMainId: z.string().max(255).nullish(),
  title: z.string().max(500).nullish(),
  status: z.string().max(40).nullish(),
  productStatus: z.string().max(40).nullish(),
  quantity: z.number().nullish(),
  salePrice: z.number().min(0).max(1e8).nullish(),
  rejectInfo: z.union([z.string().max(2000), z.array(z.string().max(2000)).max(50)]).nullish(),
})

const queryPageSchema = z.object({
  content: z.array(productSchema).max(QUERY_SIZE).default([]),
  totalPages: z.number().int().nonnegative().default(0),
})

/** N11's product statuses in the shared words (satici-urun-sorgulama). */
const STATUS: Readonly<Record<string, RemoteListingStatus>> = {
  active: "on_sale",
  suspended: "off_sale",
  unlisted: "off_sale",
  incatalogapproval: "pending",
  inapproval: "pending",
  catalogrejected: "rejected",
  prohibited: "rejected",
}

export function n11RemoteState(row: z.infer<typeof productSchema>): RemoteListingState {
  const word = (row.status ?? row.productStatus ?? "").toLowerCase()
  const status = STATUS[word] ?? "unknown"
  const reasons =
    row.rejectInfo === null || row.rejectInfo === undefined
      ? []
      : Array.isArray(row.rejectInfo)
        ? row.rejectInfo
        : [row.rejectInfo]
  const remoteId = row.n11ProductId ?? row.id
  return {
    key: row.stockCode,
    remoteListingId: remoteId === null || remoteId === undefined ? null : String(remoteId),
    remoteGroupId: row.productMainId ?? null,
    status,
    onSale: status === "on_sale",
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

const QUERY_FILTER: Partial<Record<RemoteListingStatus, string>> = {
  pending: "InApproval",
  rejected: "CatalogRejected",
}

export function n11Listings(
  api: N11Api,
  credentials: N11Credentials,
  defaults: N11ListingDefaults | null
) {
  async function push(items: ListingPayload[]): Promise<SubmitResult> {
    const ops = new Set(items.map((item) => item.op))
    if (ops.size !== 1 || items.length === 0 || items.length > 1000) {
      throw new Error("n11: one op and 1 to 1000 lines a task")
    }
    if (!defaults) {
      throw new ProviderError({
        provider: "n11",
        providerCode: "error_shipment_template_missing",
        retryable: false,
        providerMessage: "N11: shipmentTemplate",
      })
    }
    const create = ops.has("create")
    const body = await api.request(credentials, "products", {
      method: "POST",
      path: ["ms", "product", "tasks", create ? "product-create" : "product-update"],
      json: {
        payload: {
          integrator: N11_INTEGRATOR,
          skus: items.map((item) => n11Sku(item, defaults)),
        },
      },
      schema: taskSchema,
    })
    if (body.status?.toUpperCase() === "REJECT") {
      throw taskRejected(body.reasons)
    }
    return { ref: String(body.id) }
  }

  const readPage = (query: Record<string, string>) =>
    api.request(credentials, "products", {
      method: "GET",
      path: ["ms", "product-query"],
      query,
      schema: queryPageSchema,
    })

  async function readKeys(
    keys: readonly string[],
    beat: () => Promise<void>
  ): Promise<Page<RemoteListingState>> {
    const wanted = new Set(keys)
    const items: RemoteListingState[] = []
    if (wanted.size <= N11_KEY_READS_MAX) {
      for (const key of wanted) {
        const body = await readPage({ stockCode: key, page: "0", size: "1" })
        items.push(...body.content.filter((row) => row.stockCode === key).map(n11RemoteState))
      }
      await beat()
      return { items }
    }
    for (let page = 0; wanted.size > 0; page++) {
      if (page >= KEY_SCAN_PAGES) {
        // Cut before the last page: a key not seen may still be there; never read as "new"
        throw new Error("n11: the listing scan was cut before its last page")
      }
      const body = await readPage({ page: String(page), size: String(QUERY_SIZE) })
      for (const row of body.content) {
        if (wanted.delete(row.stockCode)) {
          items.push(n11RemoteState(row))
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
    if (query.cursor !== undefined && !/^\d{1,4}$/.test(query.cursor)) {
      throw new Error("n11: unknown listing cursor")
    }
    const page = Number(query.cursor ?? "0")
    const filter = query.status ? QUERY_FILTER[query.status] : undefined
    const body = await readPage({
      ...(filter ? { productStatus: filter } : {}),
      page: String(page),
      size: String(QUERY_SIZE),
    })
    const next = page + 1 < body.totalPages ? String(page + 1) : undefined
    return { items: body.content.map(n11RemoteState), ...(next ? { cursor: next } : {}) }
  }

  return { push, read }
}
