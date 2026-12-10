import { createServer } from "node:http"
import type { ServerResponse } from "node:http"
import type { AddressInfo, Socket } from "node:net"
import { SUB_LIST, filtered } from "./query"
import { WOOCOMMERCE_STORE } from "./store"

/**
 * A local stand-in for a WordPress site's WooCommerce REST API v3 (docs/07:
 * tests never call the real provider; adr/0042). Basic auth with the
 * key's consumer key and secret, lists paged as WooCommerce pages them
 * (`page`, `per_page` up to 100, `X-WP-Total`, `X-WP-TotalPages`), its
 * errors in WooCommerce's shape. Keys sent in the query string are
 * counted and refused: the platform never sends them so.
 */

export interface FakeWooCommerceKey {
  consumerKey: string
  consumerSecret: string
  /** WooCommerce's key permissions; `write` cannot read. */
  permission?: "read" | "write" | "read_write"
}

export interface FakeWooCommerceData {
  name: string
  currency: string
  /** Records by list (`customers`, `orders`, `products`, …), oldest first. */
  lists: Record<string, Record<string, unknown>[]>
}

export interface FakeWooCommerceCall {
  path: string
  query: Record<string, string>
  /** Whether a Basic auth header came with it. */
  basic: boolean
}

export interface FakeWooCommerce {
  /** The origin the backend takes as `WOOCOMMERCE_BASE_URL`. */
  url: string
  data: FakeWooCommerceData
  calls: FakeWooCommerceCall[]
  /** The key's user is no shop manager: every read is `woocommerce_rest_cannot_view` (403). */
  cannotView: (value: boolean) => void
  /**
   * The next `count` calls answer 429 with `Retry-After: seconds`; after
   * `after` calls answered first (a site that starts refusing half-way).
   */
  rateLimit: (count: number, seconds?: number, after?: number) => void
  /**
   * Every call the test names answers 429 (`Retry-After: 0`) until cleared
   * with null: a site that turns a run away half-way, at a page of its choosing.
   */
  refuseWhen: (test: ((call: FakeWooCommerceCall) => boolean) | null) => void
  /** Every call is redirected there (a www/apex move); null stops it. */
  redirectTo: (location: string | null) => void
  /** The next list answer is padded past `bytes`. */
  oversize: (bytes: number) => void
  close: () => Promise<void>
}

export interface FakeWooCommerceOptions {
  port?: number
  data?: Partial<FakeWooCommerceData>
}

const API = "/wp-json/wc/v3/"
const MAX_PER_PAGE = 100

function json(res: ServerResponse, status: number, body: unknown, headers = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=UTF-8", ...headers })
  res.end(JSON.stringify(body))
}

// WooCommerce's and WordPress's REST error shape
const error = (code: string, message: string, status: number) => ({
  code,
  message,
  data: { status },
})

export async function startFakeWooCommerce(
  key: FakeWooCommerceKey,
  options: FakeWooCommerceOptions = {}
): Promise<FakeWooCommerce> {
  const data: FakeWooCommerceData = {
    ...structuredClone(WOOCOMMERCE_STORE),
    ...options.data,
  }
  const calls: FakeWooCommerceCall[] = []
  const sockets = new Set<Socket>()
  let forbidden = false
  let limited = 0
  let limitAfter = 0
  let refusing: ((call: FakeWooCommerceCall) => boolean) | null = null
  let retryAfter = 1
  let redirect: string | null = null
  let padding = 0

  const authorized = (header: string | undefined): boolean => {
    const [scheme, value] = (header ?? "").split(" ")
    if (scheme !== "Basic" || value === undefined) {
      return false
    }
    const decoded = Buffer.from(value, "base64").toString("utf8")
    return decoded === `${key.consumerKey}:${key.consumerSecret}`
  }

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://site")
    const query = Object.fromEntries(url.searchParams)
    calls.push({
      path: url.pathname,
      query,
      basic: (req.headers.authorization ?? "").startsWith("Basic "),
    })
    if (redirect !== null) {
      res.writeHead(301, { location: `${redirect}${url.pathname}${url.search}` })
      res.end()
      return
    }
    if (req.method !== "GET") {
      json(
        res,
        404,
        error("rest_no_route", "No route was found matching the URL and request method.", 404)
      )
      return
    }
    if (url.pathname === "/wp-json/" || url.pathname === "/wp-json") {
      json(res, 200, {
        name: data.name,
        description: "",
        url: "",
        namespaces: ["oembed/1.0", "wp/v2", "wc/store/v1", "wc/v3"],
      })
      return
    }
    if (!url.pathname.startsWith(API)) {
      json(
        res,
        404,
        error("rest_no_route", "No route was found matching the URL and request method.", 404)
      )
      return
    }
    if ("consumer_key" in query || "consumer_secret" in query) {
      json(
        res,
        401,
        error("woocommerce_rest_authentication_error", "Consumer key is invalid.", 401)
      )
      return
    }
    if (!authorized(req.headers.authorization)) {
      json(
        res,
        401,
        error("woocommerce_rest_authentication_error", "Consumer key is invalid.", 401)
      )
      return
    }
    if (key.permission === "write") {
      json(
        res,
        401,
        error(
          "woocommerce_rest_authentication_error",
          "The API key provided does not have read permissions.",
          401
        )
      )
      return
    }
    const call = calls.at(-1)
    if (refusing && call && refusing(call)) {
      json(res, 429, error("too_many_requests", "Too many requests.", 429), { "retry-after": "0" })
      return
    }
    if (limited > 0 && limitAfter > 0) {
      limitAfter -= 1
    } else if (limited > 0) {
      limited -= 1
      json(res, 429, error("too_many_requests", "Too many requests.", 429), {
        "retry-after": String(retryAfter),
      })
      return
    }
    if (forbidden) {
      json(
        res,
        403,
        error("woocommerce_rest_cannot_view", "Sorry, you cannot list resources.", 403)
      )
      return
    }
    const route = url.pathname.slice(API.length).replace(/\/+$/, "")
    if (route === "data/currencies/current") {
      json(res, 200, { code: data.currency, name: "Türk lirası", symbol: "&#8378;" })
      return
    }
    const stored = data.lists[route] ?? (SUB_LIST.test(route) ? [] : undefined)
    if (!stored) {
      json(
        res,
        404,
        error("rest_no_route", "No route was found matching the URL and request method.", 404)
      )
      return
    }
    const perPage = Number(query["per_page"] ?? 10)
    const page = Number(query["page"] ?? 1)
    if (!Number.isInteger(perPage) || perPage < 1 || perPage > MAX_PER_PAGE) {
      json(res, 400, error("rest_invalid_param", "Invalid parameter(s): per_page", 400))
      return
    }
    const list = filtered(route, stored, query)
    const totalPages = Math.ceil(list.length / perPage)
    const fields = query["_fields"]?.split(",")
    const items = list
      .slice((page - 1) * perPage, page * perPage)
      .map((item) =>
        fields ? Object.fromEntries(fields.map((field) => [field, item[field]])) : item
      )
    const body = JSON.stringify(items)
    res.writeHead(200, {
      "content-type": "application/json; charset=UTF-8",
      "x-wp-total": String(list.length),
      "x-wp-totalpages": String(totalPages),
    })
    if (padding > 0) {
      const bytes = padding
      padding = 0
      res.end(`${body}${" ".repeat(bytes)}`)
      return
    }
    res.end(body)
  })
  server.on("connection", (socket) => {
    sockets.add(socket)
    socket.on("close", () => sockets.delete(socket))
  })
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, "127.0.0.1", resolve))
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`

  return {
    url: origin,
    data,
    calls,
    cannotView: (value) => {
      forbidden = value
    },
    rateLimit: (count, seconds = 1, after = 0) => {
      limited = count
      retryAfter = seconds
      limitAfter = after
    },
    refuseWhen: (test) => {
      refusing = test
    },
    redirectTo: (location) => {
      redirect = location
    },
    oversize: (bytes) => {
      padding = bytes
    },
    close: async () => {
      for (const socket of sockets) {
        socket.destroy()
      }
      await new Promise<void>((resolve) =>
        server.close(() => {
          resolve()
        })
      )
    },
  }
}
