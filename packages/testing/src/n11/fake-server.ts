import { randomBytes } from "node:crypto"
import { createServer } from "node:http"
import type { AddressInfo, Socket } from "node:net"
import { FAKE_SHOPIFY_PNG } from "../shopify/files"
import { fakeN11Catalog, n11CatalogAnswer } from "./catalog"
import type { FakeN11Catalog } from "./catalog"
import { fakeN11Products, n11ProductQuery, n11TaskAnswer, n11TaskDetail } from "./products"
import type { FakeN11Products } from "./products"

/**
 * A stand-in for N11's seller REST API (developer.n11.com), the read half
 * S1 needs: the app key and secret in headers on every call (401 without
 * them), the category tree and attributes, and the order list
 * (`/rest/delivery/v1/shipmentPackages`) with N11's documented limits: a
 * date window of at most 15 days, pages of at most 100 from 0. Answers can
 * be queued (a 429, a 503) to drive the client's retries. Its root is
 * `<url>`, like `https://api.n11.com`.
 */

export interface FakeN11Account {
  appKey: string
  appSecret: string
}

export interface FakeN11Request {
  method: string
  path: string
  query: Record<string, string>
  /** Whether both headers matched the account; the headers themselves are not kept. */
  authorized: boolean
}

export interface FakeN11Reply {
  status: number
  body?: unknown
  headers?: Record<string, string>
}

export interface FakeN11Line {
  orderLineId: number
  stockCode: string
  barcode: string | null
  quantity: number
  price: number
  productName?: string
  commissionRate?: number
  orderItemLineItemStatusName?: string
}

/** A package as N11 lists it (the fields the adapter reads; personal data left out). */
export interface FakeN11Package {
  id: number | null
  orderNumber: string
  shipmentPackageStatus: string
  currencyType: string
  totalAmount: number
  orderDate: number
  lastModifiedDate: number
  lines: FakeN11Line[]
  /** Made-up test data only; N11's field names to be confirmed (F16). */
  shippingAddress?: Record<string, string>
  billingAddress?: Record<string, string>
  cargoTrackingNumber?: string
  cargoProviderName?: string
}

export interface FakeN11Options {
  /** A free port by default; a fixed one for a dev backend's N11_BASE_URL. */
  port?: number
  /** The header names it expects; N11's real spelling is to be confirmed (F16). */
  authHeaders?: { key: string; secret: string }
}

export interface FakeN11 {
  /** The API's root: the backend's N11_BASE_URL. */
  url: string
  account: FakeN11Account
  requests: FakeN11Request[]
  catalog: FakeN11Catalog
  /** The packages the order list answers from; a test may add or change them. */
  packages: FakeN11Package[]
  /** Products, tasks and SKUs set to fail (product tasks, price-stock, product query). */
  products: FakeN11Products
  /** The request bodies of the write calls, in order (no headers kept). */
  bodies: { path: string; body: unknown }[]
  queue: (...replies: FakeN11Reply[]) => void
  close: () => Promise<void>
}

/** A random account each run: no fixed secret a scanner could take for a real one (docs/04). */
export const fakeN11Account = (): FakeN11Account => ({
  appKey: `fake-n11-key-${randomBytes(8).toString("hex")}`,
  appSecret: `fake-n11-secret-${randomBytes(10).toString("hex")}`,
})

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_WINDOW_MS = 15 * DAY_MS
const MAX_SIZE = 100

const failure = (message: string) => ({ status: "FAILURE", message })

/** The order list's answer for its query, or a refusal as [status, body]. */
function packagesAnswer(
  packages: FakeN11Package[],
  query: Record<string, string>
): [number, unknown] {
  const page = Number(query["page"] ?? 0)
  const size = Number(query["size"] ?? MAX_SIZE)
  if (
    !Number.isInteger(page) ||
    page < 0 ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > MAX_SIZE
  ) {
    return [400, failure("size must be 1..100, page from 0")]
  }
  let rows = packages
  if (query["orderNumber"]) {
    rows = rows.filter((pkg) => pkg.orderNumber === query["orderNumber"])
  } else if (query["startDate"] || query["endDate"]) {
    const start = Number(query["startDate"])
    const end = Number(query["endDate"])
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end < start ||
      end - start > MAX_WINDOW_MS
    ) {
      return [400, failure("the date window is at most 15 days")]
    }
    rows = rows.filter((pkg) => pkg.lastModifiedDate >= start && pkg.lastModifiedDate <= end)
  }
  if (query["status"]) {
    rows = rows.filter((pkg) => pkg.shipmentPackageStatus === query["status"])
  }
  rows = [...rows].sort((a, b) => a.lastModifiedDate - b.lastModifiedDate)
  return [
    200,
    {
      content: rows.slice(page * size, (page + 1) * size),
      page,
      size,
      totalElements: rows.length,
      totalPages: Math.ceil(rows.length / size),
    },
  ]
}

const TASK_PATH = /^\/ms\/product\/tasks\/(product-create|product-update|price-stock-update)$/

/** The order line update: Picking only (siparis-kalemlerini-guncelleme-servisi). */
function lineUpdate(packages: FakeN11Package[], body: unknown): [number, unknown] {
  const input = body as { lines?: { lineId?: unknown }[]; status?: unknown } | null
  if (input?.status !== "Picking" || !Array.isArray(input.lines) || input.lines.length === 0) {
    return [400, failure("status Picking and lines are required")]
  }
  const ids = new Set(input.lines.map((line) => Number(line.lineId)))
  const hit = packages.filter((pkg) => pkg.lines.some((line) => ids.has(line.orderLineId)))
  if (hit.length === 0) {
    return [400, failure("lines not found")]
  }
  for (const pkg of hit) {
    if (pkg.shipmentPackageStatus !== "Created" && pkg.shipmentPackageStatus !== "Picking") {
      return [400, failure("package is not Created")]
    }
    pkg.shipmentPackageStatus = "Picking"
    pkg.lastModifiedDate = Date.now()
  }
  return [200, { status: "SUCCESS" }]
}

/** The write calls and the product query; undefined for any other path. */
function writeAnswer(
  products: FakeN11Products,
  packages: FakeN11Package[],
  method: string,
  url: URL,
  query: Record<string, string>,
  body: unknown
): [number, unknown] | undefined {
  const task = TASK_PATH.exec(url.pathname)
  if (method === "POST" && task) {
    return n11TaskAnswer(products, task[1] ?? "", body)
  }
  if (method === "POST" && url.pathname === "/ms/product/task-details/page-query") {
    return n11TaskDetail(products, body)
  }
  if (method === "GET" && url.pathname === "/ms/product-query") {
    return n11ProductQuery(products, query)
  }
  if (method === "PUT" && url.pathname === "/rest/order/v1/update") {
    return lineUpdate(packages, body)
  }
  return undefined
}

export async function startFakeN11(
  account: FakeN11Account = fakeN11Account(),
  options: FakeN11Options = {}
): Promise<FakeN11> {
  const names = options.authHeaders ?? { key: "appkey", secret: "appsecret" }
  const requests: FakeN11Request[] = []
  const queued: FakeN11Reply[] = []
  const catalog = fakeN11Catalog()
  const packages: FakeN11Package[] = []
  const products = fakeN11Products()
  const bodies: { path: string; body: unknown }[] = []
  const sockets = new Set<Socket>()

  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => {
      const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res
          .writeHead(status, { "content-type": "application/json", ...headers })
          .end(JSON.stringify(body))
      }
      const url = new URL(req.url ?? "/", "http://fake")
      const query = Object.fromEntries(url.searchParams)
      // Node lowercases header names: N11's `appKey` and `appkey` are the same header
      const authorized =
        req.headers[names.key.toLowerCase()] === account.appKey &&
        req.headers[names.secret.toLowerCase()] === account.appSecret
      requests.push({ method: req.method ?? "", path: url.pathname, query, authorized })

      // The catalogue's pictures (the product import): any `.png`, `missing-…` is not there
      const picture = /^\/images\/([a-z0-9-]+\.png)$/.exec(url.pathname)?.[1]
      if (req.method === "GET" && picture) {
        if (picture.startsWith("missing-")) {
          res.writeHead(404, { "content-type": "text/plain" }).end("yok")
        } else {
          res.writeHead(200, { "content-type": "image/png" }).end(FAKE_SHOPIFY_PNG)
        }
        return
      }
      const next = queued.shift()
      if (next) {
        reply(next.status, next.body ?? {}, next.headers)
        return
      }
      if (!authorized) {
        reply(401, failure("Unauthorized"))
        return
      }
      const raw = Buffer.concat(chunks).toString("utf8")
      let body: unknown
      try {
        body = raw === "" ? null : JSON.parse(raw)
      } catch {
        reply(400, failure("invalid json"))
        return
      }
      if (req.method !== "GET") {
        bodies.push({ path: url.pathname, body })
      }
      const written = writeAnswer(products, packages, req.method ?? "", url, query, body)
      if (written) {
        reply(written[0], written[1])
        return
      }
      if (req.method === "GET" && url.pathname === "/rest/delivery/v1/shipmentPackages") {
        const [status, body] = packagesAnswer(packages, query)
        reply(status, body)
        return
      }
      const fromCatalog = req.method === "GET" ? n11CatalogAnswer(catalog, url.pathname) : undefined
      if (fromCatalog !== undefined) {
        reply(200, fromCatalog)
        return
      }
      reply(404, failure("Not found"))
    })
  })
  server.on("connection", (socket) => {
    sockets.add(socket)
    socket.on("close", () => sockets.delete(socket))
  })
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo

  return {
    url: `http://127.0.0.1:${String(port)}`,
    account,
    requests,
    catalog,
    packages,
    products,
    bodies,
    queue: (...replies) => {
      queued.push(...replies)
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        for (const socket of sockets) {
          socket.destroy()
        }
        server.close((error) => {
          if (error) {
            reject(error)
          } else {
            resolve()
          }
        })
      }),
  }
}
