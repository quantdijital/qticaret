import { catalogVariants } from "../marketplace-catalog"
import type { FakeCatalogProduct } from "../marketplace-catalog"

/**
 * The fake Trendyol's listings (T-P3, docs/entegrasyonlar/pazaryeri.md
 * §11): product V2 batches (create, update), their results, the seller's
 * listings read by barcode or a page at a time, brands by name. Scenario
 * knobs drive the flows the backend must survive: a batch held in
 * progress, a line refused with Trendyol's reasons, approval later, a
 * rejection after approval review, a document asked for, a listing taken
 * off sale.
 */

export interface FakeTrendyolListing {
  id: number
  barcode: string
  productMainId: string
  title: string
  approved: boolean
  rejected: boolean
  archived: boolean
  onSale: boolean
  quantity: number
  salePrice: number
  reasons: string[]
  /** The import's read (adr/0092 Ek 2026-12-03): the rest of filterProducts' line. */
  details?: Record<string, unknown>
}

export interface FakeTrendyolBatchItem {
  barcode: string
  ok: boolean
  reasons: string[]
}

export interface FakeTrendyolListings {
  products: Map<string, FakeTrendyolListing>
  batches: Map<string, { done: boolean; items: FakeTrendyolBatchItem[] }>
  /** Bodies sent, in order (create and update), for assertions. */
  sent: { method: string; items: Record<string, unknown>[] }[]
  /** A barcode's refusal reasons in its batch result. */
  refuse: Map<string, string[]>
  /** New batches stay in progress until `finishBatches`. */
  holdBatches: boolean
  /** A new listing is approved at once (else it waits for `approve`). */
  autoApprove: boolean
  brands: { id: number; name: string }[]
  finishBatches: () => void
  approve: (barcode: string) => void
  reject: (barcode: string, reasons: string[]) => void
  delist: (barcode: string) => void
  /** The seller's catalogue as listings (the product import), pictures on `origin`. */
  seedCatalog: (products: readonly FakeCatalogProduct[], origin: string) => void
}

export function fakeTrendyolListings(): FakeTrendyolListings {
  const state: FakeTrendyolListings = {
    products: new Map(),
    batches: new Map(),
    sent: [],
    refuse: new Map(),
    holdBatches: false,
    autoApprove: false,
    brands: [
      { id: 101, name: "Örnek Marka" },
      { id: 102, name: "Deneme Marka" },
    ],
    finishBatches: () => {
      for (const batch of state.batches.values()) {
        batch.done = true
      }
    },
    approve: (barcode) => {
      const row = state.products.get(barcode)
      if (row) {
        Object.assign(row, { approved: true, rejected: false, onSale: true, reasons: [] })
      }
    },
    reject: (barcode, reasons) => {
      const row = state.products.get(barcode)
      if (row) {
        Object.assign(row, { approved: false, rejected: true, onSale: false, reasons })
      }
    },
    delist: (barcode) => {
      state.products.delete(barcode)
    },
    seedCatalog: (products, origin) => {
      for (const [product, variant] of catalogVariants(products)) {
        const key = variant.barcode ?? `nobarcode:${variant.stockCode ?? String(nextId)}`
        const row: FakeTrendyolListing = {
          id: nextId++,
          barcode: variant.barcode ?? "",
          productMainId: product.productMainId,
          title: product.title,
          approved: product.state === "on_sale" || product.state === "archived",
          rejected: product.state === "rejected",
          archived: product.state === "archived",
          onSale: product.state === "on_sale",
          quantity: variant.quantity,
          salePrice: variant.salePrice,
          reasons: product.state === "rejected" ? ["Görsel kalitesi yetersiz"] : [],
          details: {
            stockCode: variant.stockCode,
            description: product.description,
            brand: product.brand,
            brandId: product.brandId,
            categoryName: product.categoryName,
            pimCategoryId: product.categoryId,
            images: product.images.map((path) => ({ url: `${origin}${path}` })),
            attributes: product.attributes.map((each, index) => ({
              attributeId: 9000 + index,
              attributeName: each.name,
              attributeValue: each.value,
            })),
            ...(variant.color ? { color: variant.color } : {}),
            ...(variant.size ? { size: variant.size } : {}),
            listPrice: variant.listPrice,
            vatRate: product.vatRate,
            locked: false,
            dimensionalWeight: 2,
          },
        }
        state.products.set(state.products.has(key) ? `${key}:${String(row.id)}` : key, row)
      }
    },
  }
  return state
}

let nextId = 9000
let nextBatch = 1

const textOf = (value: unknown, fallback: string): string =>
  typeof value === "string" || typeof value === "number" ? String(value) : fallback

const itemsOf = (body: unknown): Record<string, unknown>[] => {
  const items = (body as { items?: unknown } | null)?.items
  return Array.isArray(items) ? (items as Record<string, unknown>[]) : []
}

/** A batch of create (POST) or update (PUT) lines; its id. */
function submit(state: FakeTrendyolListings, method: string, body: unknown): string {
  const items = itemsOf(body)
  state.sent.push({ method, items })
  const results: FakeTrendyolBatchItem[] = items.map((item) => {
    const barcode = textOf(item["barcode"], "")
    const reasons = state.refuse.get(barcode)
    if (reasons) {
      return { barcode, ok: false, reasons }
    }
    const known = state.products.get(barcode)
    if (method === "PUT" && !known) {
      return { barcode, ok: false, reasons: ["Ürün bulunamadı."] }
    }
    const row: FakeTrendyolListing = known ?? {
      id: nextId++,
      barcode,
      productMainId: textOf(item["productMainId"], ""),
      title: "",
      approved: state.autoApprove,
      rejected: false,
      archived: false,
      onSale: state.autoApprove,
      quantity: Number(item["quantity"] ?? 0),
      salePrice: Number(item["salePrice"] ?? 0),
      reasons: [],
    }
    row.title = textOf(item["title"], row.title)
    state.products.set(barcode, row)
    return { barcode, ok: true, reasons: [] }
  })
  const id = `batch-${String(nextBatch++)}`
  state.batches.set(id, { done: !state.holdBatches, items: results })
  return id
}

/** The listings' answer for a path, or undefined when the path is not theirs. */
export function listingsAnswer(
  state: FakeTrendyolListings,
  method: string,
  url: URL,
  body: unknown,
  sellerId: string
): { status: number; body: unknown } | undefined {
  const root = `/integration/product/sellers/${sellerId}`
  const path = url.pathname
  if (path === `${root}/v2/products` && (method === "POST" || method === "PUT")) {
    return { status: 200, body: { batchRequestId: submit(state, method, body) } }
  }
  const batch = new RegExp(`^${root}/products/batch-requests/([^/]+)$`).exec(path)?.[1]
  if (method === "GET" && batch !== undefined) {
    const found = state.batches.get(batch)
    if (!found) {
      return { status: 404, body: { errors: [{ key: "not.found", message: "Batch" }] } }
    }
    return {
      status: 200,
      body: {
        batchRequestId: batch,
        status: found.done ? "COMPLETED" : "IN_PROGRESS",
        items: found.done
          ? found.items.map((item) => ({
              requestItem: { barcode: item.barcode },
              status: item.ok ? "SUCCESS" : "FAILED",
              failureReasons: item.reasons,
            }))
          : [],
      },
    }
  }
  if (method === "GET" && path === `${root}/products`) {
    const barcode = url.searchParams.get("barcode")
    const approved = url.searchParams.get("approved")
    const archived = url.searchParams.get("archived")
    const page = Number(url.searchParams.get("page") ?? "0")
    const size = Math.max(1, Number(url.searchParams.get("size") ?? "50"))
    const rows = [...state.products.values()].filter(
      (row) =>
        (barcode === null || row.barcode === barcode) &&
        (approved === null || String(row.approved) === approved) &&
        (archived === null || String(row.archived) === archived)
    )
    return {
      status: 200,
      body: {
        page,
        size,
        totalElements: rows.length,
        totalPages: Math.ceil(rows.length / size),
        content: rows.slice(page * size, (page + 1) * size).map((row) => ({
          ...row.details,
          id: row.id,
          barcode: row.barcode,
          productMainId: row.productMainId,
          title: row.title,
          approved: row.approved,
          rejected: row.rejected,
          archived: row.archived,
          onSale: row.onSale,
          quantity: row.quantity,
          salePrice: row.salePrice,
          rejectReasonDetails: row.reasons.map((reason) => ({
            rejectReason: reason,
            rejectReasonDetail: null,
          })),
        })),
      },
    }
  }
  if (method === "GET" && path === "/integration/product/brands/by-name") {
    const name = (url.searchParams.get("name") ?? "").toLocaleLowerCase("tr")
    return {
      status: 200,
      body: state.brands.filter((brand) => brand.name.toLocaleLowerCase("tr").includes(name)),
    }
  }
  return undefined
}
