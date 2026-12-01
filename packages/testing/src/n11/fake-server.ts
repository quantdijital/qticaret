import { randomBytes } from "node:crypto"
import { createServer } from "node:http"
import type { AddressInfo, Socket } from "node:net"
import { fakeN11Catalog, n11CatalogAnswer } from "./catalog"
import type { FakeN11Catalog } from "./catalog"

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

export async function startFakeN11(
  account: FakeN11Account = fakeN11Account(),
  options: FakeN11Options = {}
): Promise<FakeN11> {
  const names = options.authHeaders ?? { key: "appkey", secret: "appsecret" }
  const requests: FakeN11Request[] = []
  const queued: FakeN11Reply[] = []
  const catalog = fakeN11Catalog()
  const packages: FakeN11Package[] = []
  const sockets = new Set<Socket>()

  const server = createServer((req, res) => {
    req.resume()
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

      const next = queued.shift()
      if (next) {
        reply(next.status, next.body ?? {}, next.headers)
        return
      }
      if (!authorized) {
        reply(401, failure("Unauthorized"))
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
