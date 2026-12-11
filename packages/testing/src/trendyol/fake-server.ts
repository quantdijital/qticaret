import { randomBytes } from "node:crypto"
import { createServer } from "node:http"
import type { AddressInfo, Socket } from "node:net"
import { FAKE_SHOPIFY_PNG } from "../shopify/files"
import { catalogAnswer, fakeTrendyolCatalog } from "./catalog"
import type { FakeTrendyolCatalog } from "./catalog"
import { fakeTrendyolListings, listingsAnswer } from "./listings"
import type { FakeTrendyolListings } from "./listings"
import { claimsAnswer, fakeTrendyolClaims } from "./claims"
import type { FakeTrendyolClaims } from "./claims"
import { fakeTrendyolOrders, ordersAnswer } from "./orders"
import type { FakeTrendyolOrders } from "./orders"
import { fakeTrendyolFinance, financeAnswer } from "./finance"
import type { FakeTrendyolFinance } from "./finance"
import { invoicesAnswer } from "./invoices"
import type { FakeInvoiceWrite } from "./invoices"
import { packagesAnswer } from "./packages"
import type { FakePackageWrite } from "./packages"
import { fakeTrendyolStock, stockAnswer } from "./stock"
import type { FakeTrendyolStock } from "./stock"

/**
 * A stand-in for Trendyol's seller API (adr/0092, docs/entegrasyonlar/
 * pazaryeri.md §11), the skeleton the later PRs grow: Basic auth with the
 * account's key and secret, the `<sellerId> - <integrator>` User-Agent
 * Trendyol requires (403 without it), and the seller's addresses, the read
 * the health check makes. Answers can be queued (a 429 with Retry-After, a
 * 503, a refusal body) to drive the client's retries and error mapping.
 * Its root is `<url>`, like `https://apigw.trendyol.com/integration`.
 */

export interface FakeTrendyolAccount {
  sellerId: string
  apiKey: string
  apiSecret: string
}

export interface FakeTrendyolRequest {
  method: string
  path: string
  userAgent: string | undefined
  /** Whether the Basic auth matched the account; the header itself is not kept. */
  authorized: boolean
}

export interface FakeTrendyolReply {
  status: number
  body?: unknown
  headers?: Record<string, string>
  /**
   * Only a request to this path (its pathname) takes it; any request by
   * default. A minute job of the backend (an order or claim poll) may call
   * between the test's own requests and would otherwise take the answer
   * meant for them.
   */
  path?: string | RegExp
}

const takes = (reply: FakeTrendyolReply, path: string): boolean =>
  reply.path === undefined ||
  (typeof reply.path === "string" ? reply.path === path : reply.path.test(path))

export interface FakeTrendyolOptions {
  /** A free port by default; a fixed one for a dev backend's TRENDYOL_BASE_URL. */
  port?: number
}

export interface FakeTrendyol {
  /** The API's root: the backend's TRENDYOL_BASE_URL. */
  url: string
  account: FakeTrendyolAccount
  requests: FakeTrendyolRequest[]
  /** The category tree and attributes it answers; a test may change it in place. */
  catalog: FakeTrendyolCatalog
  /** The listings, their batches and the scenario knobs (T-P3). */
  listings: FakeTrendyolListings
  /** The shipment packages and their scenario knobs (T-P5). */
  orders: FakeTrendyolOrders
  /** The package writes it took: statuses, tracking numbers, labels (T-P7a). */
  packageWrites: FakePackageWrite[]
  /** The invoices it took, links and files (T-P7b). */
  invoiceWrites: FakeInvoiceWrite[]
  /** The claims, their decisions and the seller's cancels (T-P8). */
  claims: FakeTrendyolClaims
  /** Stock and price lines sent and their knobs (T-P4). */
  stock: FakeTrendyolStock
  /** Customer questions, answers and the settlement statement (T-P9). */
  finance: FakeTrendyolFinance
  /** The next requests (to a reply's `path`, if it names one) answer these instead, in order. */
  queue: (...replies: FakeTrendyolReply[]) => void
  close: () => Promise<void>
}

/** A random account each run: no fixed secret a scanner could take for a real one (docs/04). */
export const fakeTrendyolAccount = (): FakeTrendyolAccount => ({
  sellerId: String(100_000 + Math.floor(Math.random() * 899_999)),
  apiKey: `fake-key-${randomBytes(8).toString("hex")}`,
  apiSecret: `fake-secret-${randomBytes(10).toString("hex")}`,
})

const ROOT = "/integration"

// Trendyol words its refusals this way under any status, 401, 403 and 404 too: the
// client must still go by the status (security review O1)
const refusal = (key: string, message: string) => ({
  exception: "ClientApiAuthenticationException",
  errors: [{ key, message }],
})

export async function startFakeTrendyol(
  account: FakeTrendyolAccount = fakeTrendyolAccount(),
  options: FakeTrendyolOptions = {}
): Promise<FakeTrendyol> {
  const requests: FakeTrendyolRequest[] = []
  const queued: FakeTrendyolReply[] = []
  const catalog = fakeTrendyolCatalog()
  const listings = fakeTrendyolListings()
  const orders = fakeTrendyolOrders()
  const claims = fakeTrendyolClaims()
  const stock = fakeTrendyolStock()
  const finance = fakeTrendyolFinance()
  const packageWrites: FakePackageWrite[] = []
  const invoiceWrites: FakeInvoiceWrite[] = []
  const sockets = new Set<Socket>()
  const expectedAuth = `Basic ${Buffer.from(`${account.apiKey}:${account.apiSecret}`).toString("base64")}`

  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => {
      // A multipart body (an invoice file) is read by its handler, from the bytes
      const raw = Buffer.concat(chunks)
      const multipart = req.headers["content-type"]?.startsWith("multipart/") === true
      let body: unknown
      try {
        body = chunks.length > 0 && !multipart ? JSON.parse(raw.toString("utf8")) : null
      } catch {
        body = null
      }
      const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res
          .writeHead(status, { "content-type": "application/json", ...headers })
          .end(JSON.stringify(body))
      }
      const path = new URL(req.url ?? "/", "http://fake").pathname
      const userAgent = req.headers["user-agent"]
      const authorized = req.headers.authorization === expectedAuth
      requests.push({ method: req.method ?? "", path, userAgent, authorized })

      // The catalogue's pictures (the product import): any `.png`, `missing-…` is not there
      const picture = /^\/images\/([a-z0-9-]+\.png)$/.exec(path)?.[1]
      if (req.method === "GET" && picture) {
        if (picture.startsWith("missing-")) {
          res.writeHead(404, { "content-type": "text/plain" }).end("yok")
        } else {
          res.writeHead(200, { "content-type": "image/png" }).end(FAKE_SHOPIFY_PNG)
        }
        return
      }
      const at = queued.findIndex((reply) => takes(reply, path))
      const next = at === -1 ? undefined : queued.splice(at, 1)[0]
      if (next) {
        reply(next.status, next.body ?? {}, next.headers)
        return
      }
      if (!path.startsWith(`${ROOT}/`)) {
        reply(404, refusal("not.found", "Not found"))
        return
      }
      if (!authorized) {
        reply(401, refusal("unauthorized", "Unauthorized"))
        return
      }
      const seller = /^\/integration\/sellers\/([^/]+)\//.exec(path)?.[1]
      if (!userAgent?.startsWith(`${account.sellerId} - `)) {
        reply(403, refusal("user.agent.required", "User-Agent"))
        return
      }
      if (seller !== undefined && seller !== account.sellerId) {
        reply(403, refusal("seller.forbidden", "Seller"))
        return
      }
      if (req.method === "GET" && path === `${ROOT}/sellers/${account.sellerId}/addresses`) {
        reply(200, {
          supplierAddresses: [
            {
              id: 1,
              addressType: "Shipment",
              city: "İstanbul",
              district: "Kadıköy",
              fullAddress: "Örnek Mah. Deneme Sk. No: 1",
              isDefault: true,
            },
          ],
          defaultShipmentAddress: { id: 1 },
        })
        return
      }
      const fromClaims = claimsAnswer(
        claims,
        orders,
        req.method ?? "",
        new URL(req.url ?? "/", "http://fake"),
        body,
        account.sellerId
      )
      if (fromClaims !== undefined) {
        reply(fromClaims.status, fromClaims.body)
        return
      }
      const fromOrders = ordersAnswer(
        orders,
        req.method ?? "",
        new URL(req.url ?? "/", "http://fake"),
        account.sellerId
      )
      if (fromOrders !== undefined) {
        reply(fromOrders.status, fromOrders.body)
        return
      }
      const fromFinance = financeAnswer(
        finance,
        req.method ?? "",
        new URL(req.url ?? "/", "http://fake"),
        body,
        account.sellerId
      )
      if (fromFinance !== undefined) {
        reply(fromFinance.status, fromFinance.body)
        return
      }
      const fromInvoices = invoicesAnswer(
        orders,
        invoiceWrites,
        req.method ?? "",
        path,
        body,
        raw,
        req.headers["content-type"],
        account.sellerId
      )
      if (fromInvoices !== undefined) {
        reply(fromInvoices.status, fromInvoices.body)
        return
      }
      const fromPackages = packagesAnswer(
        orders,
        packageWrites,
        req.method ?? "",
        path,
        body,
        account.sellerId
      )
      if (fromPackages !== undefined) {
        reply(fromPackages.status, fromPackages.body)
        return
      }
      const fromStock = stockAnswer(stock, listings, req.method ?? "", path, body, account.sellerId)
      if (fromStock !== undefined) {
        reply(fromStock.status, fromStock.body)
        return
      }
      const fromListings = listingsAnswer(
        listings,
        req.method ?? "",
        new URL(req.url ?? "/", "http://fake"),
        body,
        account.sellerId
      )
      if (fromListings !== undefined) {
        reply(fromListings.status, fromListings.body)
        return
      }
      const fromCatalog = req.method === "GET" ? catalogAnswer(catalog, path) : undefined
      if (fromCatalog !== undefined) {
        reply(200, fromCatalog)
        return
      }
      reply(404, refusal("not.found", "Not found"))
    })
  })
  server.on("connection", (socket) => {
    sockets.add(socket)
    socket.on("close", () => sockets.delete(socket))
  })
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo

  return {
    url: `http://127.0.0.1:${String(port)}${ROOT}`,
    account,
    requests,
    catalog,
    listings,
    orders,
    packageWrites,
    invoiceWrites,
    claims,
    stock,
    finance,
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
