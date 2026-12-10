/**
 * The fake N11's product side (developer.n11.com, n11-marketplace-
 * entegrasyonu): product create and update tasks and the price-stock task
 * (at most 1000 SKUs; prices with a dot and at most two decimals, list ≥
 * sale; stock up to 999,999), the task's lines (`task-details/page-query`)
 * and the product query (`product-query`, size ≤ 250, one stock code). A
 * task is processed at once; a test may mark a SKU to fail (`failSku`).
 */

import { catalogVariants } from "../marketplace-catalog"
import type { FakeCatalogProduct } from "../marketplace-catalog"

export interface FakeN11Product {
  stockCode: string
  n11ProductId: number
  productMainId: string | null
  title: string
  status: string
  quantity: number
  salePrice: number
  listPrice: number
  categoryId: number | null
  attributes: unknown[]
  shipmentTemplate: string | null
  /** The import's read (adr/0092 Ek 2026-12-03): the rest of the product query's line. */
  details?: Record<string, unknown>
}

export interface FakeN11TaskLine {
  itemCode: string
  status: "SUCCESS" | "FAIL"
  reasons: string[]
}

export interface FakeN11Task {
  id: number
  type: string
  lines: FakeN11TaskLine[]
  /** REJECT after it was queued: no line applied, N11's reasons on the task. */
  rejected?: string[]
}

export interface FakeN11Products {
  products: Map<string, FakeN11Product>
  tasks: Map<number, FakeN11Task>
  /** Stock codes whose next task line fails with this reason. */
  failSku: Map<string, string>
  /** The next task is queued, then refused whole when read (REJECT, these reasons). */
  rejectNextTask: string[] | null
}

export const fakeN11Products = (): FakeN11Products => ({
  products: new Map(),
  tasks: new Map(),
  failSku: new Map(),
  rejectNextTask: null,
})

const failure = (message: string) => ({ status: "FAILURE", message })
const twoDecimals = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= 0 &&
  Math.abs(value * 100 - Math.round(value * 100)) < 1e-6

type Sku = Record<string, unknown>

const TYPES: Readonly<Record<string, string>> = {
  "product-create": "PRODUCT_CREATE",
  "product-update": "PRODUCT_UPDATE",
  "price-stock-update": "SKU_UPDATE",
}

let nextId = 7_000_000

function applySku(state: FakeN11Products, kind: string, sku: Sku): FakeN11TaskLine {
  const stockCode = typeof sku["stockCode"] === "string" ? sku["stockCode"] : ""
  const fail = state.failSku.get(stockCode)
  if (fail !== undefined) {
    state.failSku.delete(stockCode)
    return { itemCode: stockCode, status: "FAIL", reasons: [fail] }
  }
  const current = state.products.get(stockCode)
  if (kind === "product-create") {
    state.products.set(stockCode, {
      stockCode,
      n11ProductId: (nextId += 1),
      productMainId: typeof sku["productMainId"] === "string" ? sku["productMainId"] : null,
      title: typeof sku["title"] === "string" ? sku["title"] : "",
      status: "InApproval",
      quantity: Number(sku["quantity"] ?? 0),
      salePrice: Number(sku["salePrice"] ?? 0),
      listPrice: Number(sku["listPrice"] ?? 0),
      categoryId: typeof sku["categoryId"] === "number" ? sku["categoryId"] : null,
      attributes: Array.isArray(sku["attributes"]) ? sku["attributes"] : [],
      shipmentTemplate:
        typeof sku["shipmentTemplate"] === "string" ? sku["shipmentTemplate"] : null,
    })
    return { itemCode: stockCode, status: "SUCCESS", reasons: [] }
  }
  if (!current) {
    return { itemCode: stockCode, status: "FAIL", reasons: ["Ürün bulunamadı"] }
  }
  if (kind === "product-update") {
    if (Array.isArray(sku["attributes"])) {
      current.attributes = sku["attributes"]
    }
    return { itemCode: stockCode, status: "SUCCESS", reasons: [] }
  }
  if (sku["quantity"] !== undefined) {
    current.quantity = Number(sku["quantity"])
  }
  if (sku["salePrice"] !== undefined) {
    current.salePrice = Number(sku["salePrice"])
    current.listPrice = Number(sku["listPrice"])
  }
  return { itemCode: stockCode, status: "SUCCESS", reasons: [] }
}

/** Why a SKU is refused before the task is queued (the task answers REJECT). */
function refusal(kind: string, sku: Sku): string | null {
  if (typeof sku["stockCode"] !== "string" || sku["stockCode"] === "") {
    return "stockCode zorunludur"
  }
  if (kind === "price-stock-update" || kind === "product-create") {
    const sale = sku["salePrice"]
    const list = sku["listPrice"]
    if (sale !== undefined || list !== undefined) {
      if (!twoDecimals(sale) || !twoDecimals(list) || list < sale) {
        return "listPrice ve salePrice birlikte, iki ondalıkla ve listPrice >= salePrice"
      }
    }
    const quantity = sku["quantity"]
    if (
      quantity !== undefined &&
      (!Number.isInteger(quantity) || Number(quantity) < 0 || Number(quantity) > 999_999)
    ) {
      return "quantity 0-999999"
    }
  }
  if (kind === "product-create" && typeof sku["shipmentTemplate"] !== "string") {
    return "shipmentTemplate zorunludur"
  }
  return null
}

/** A task's answer, or a refusal as [status, body]. */
export function n11TaskAnswer(
  state: FakeN11Products,
  kind: string,
  body: unknown
): [number, unknown] {
  const type = TYPES[kind]
  const payload = (body as { payload?: { integrator?: unknown; skus?: unknown } } | null)?.payload
  if (!type || !payload || !Array.isArray(payload.skus) || typeof payload.integrator !== "string") {
    return [400, failure("payload.integrator and payload.skus are required")]
  }
  const skus = payload.skus as Sku[]
  if (skus.length === 0 || skus.length > 1000) {
    return [400, failure("1-1000 skus")]
  }
  const id = (nextId += 1)
  const reasons = skus.flatMap((sku) => refusal(kind, sku) ?? [])
  if (reasons.length > 0) {
    return [200, { id, type, status: "REJECT", reasons }]
  }
  if (state.rejectNextTask) {
    state.tasks.set(id, { id, type, lines: [], rejected: state.rejectNextTask })
    state.rejectNextTask = null
    return [200, { id, type, status: "IN_QUEUE", reasons: [] }]
  }
  state.tasks.set(id, { id, type, lines: skus.map((sku) => applySku(state, kind, sku)) })
  return [200, { id, type, status: "IN_QUEUE", reasons: [] }]
}

export function n11TaskDetail(state: FakeN11Products, body: unknown): [number, unknown] {
  const query = body as { taskId?: unknown; pageable?: { page?: unknown; size?: unknown } } | null
  const task = state.tasks.get(Number(query?.taskId))
  if (!task) {
    return [404, failure("task not found")]
  }
  const page = Number(query?.pageable?.page ?? 0)
  const size = Number(query?.pageable?.size ?? 100)
  return [
    200,
    {
      taskId: task.id,
      status: task.rejected ? "REJECT" : "PROCESSED",
      reasons: task.rejected ?? [],
      skus: {
        content: task.lines.slice(page * size, (page + 1) * size),
        totalPages: Math.max(1, Math.ceil(task.lines.length / size)),
      },
    },
  ]
}

let seeded = 70_000

/** The seller's catalogue as N11 SKUs (the product import), pictures on `origin`; keyed by stock code. */
export function seedN11Catalog(
  state: FakeN11Products,
  products: readonly FakeCatalogProduct[],
  origin: string
): void {
  for (const [product, variant] of catalogVariants(products)) {
    // N11's key is the stock code: a SKU without one is not listed there
    if (!variant.stockCode) {
      continue
    }
    state.products.set(variant.stockCode, {
      stockCode: variant.stockCode,
      n11ProductId: seeded++,
      productMainId: product.productMainId,
      title: product.title,
      status:
        product.state === "on_sale"
          ? "Active"
          : product.state === "archived"
            ? "Deleted"
            : product.state === "rejected"
              ? "CatalogRejected"
              : "InApproval",
      quantity: variant.quantity,
      salePrice: variant.salePrice,
      listPrice: variant.listPrice,
      categoryId: product.categoryId,
      attributes: [
        { id: 1, name: "Marka", value: product.brand },
        ...(variant.size ? [{ id: 3001, name: "Beden", value: variant.size }] : []),
        ...(variant.color ? [{ id: 3002, name: "Renk", value: variant.color }] : []),
        ...product.attributes.map((each, index) => ({ id: 4000 + index, ...each })),
      ],
      shipmentTemplate: null,
      details: {
        ...(variant.barcode ? { barcode: variant.barcode } : {}),
        description: product.description,
        vatRate: product.vatRate,
        categoryName: product.categoryName,
        images: product.images.map((path) => ({ url: `${origin}${path}` })),
      },
    })
  }
}

export function n11ProductQuery(
  state: FakeN11Products,
  query: Record<string, string>
): [number, unknown] {
  const page = Number(query["page"] ?? 0)
  const size = Number(query["size"] ?? 20)
  if (!Number.isInteger(page) || page < 0 || !Number.isInteger(size) || size < 1 || size > 250) {
    return [400, failure("size must be 1..250, page from 0")]
  }
  let rows = [...state.products.values()]
  if (query["stockCode"]) {
    rows = rows.filter((row) => row.stockCode === query["stockCode"])
  }
  if (query["productStatus"]) {
    rows = rows.filter((row) => row.status === query["productStatus"])
  }
  return [
    200,
    {
      content: rows
        .slice(page * size, (page + 1) * size)
        .map(({ details, ...row }) => ({ ...row, ...details })),
      totalPages: Math.ceil(rows.length / size),
      totalElements: rows.length,
    },
  ]
}
