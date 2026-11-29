import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type * as Env from "@/lib/env"
import { noteRateLimited } from "@/lib/store-api/busy"
import { storeCaches } from "@/lib/store-api/registry"

const edge = vi.hoisted(() => ({
  edgeSite: vi.fn(),
  resolveForProxy: vi.fn(),
  reportNotFound: vi.fn(),
  backendFileResponse: vi.fn(),
}))
const gate = vi.hoisted(() => ({
  maintenanceGate: vi.fn(() => Promise.resolve({ blocked: null, bypassed: false })),
}))
vi.mock("@/lib/store-api/edge", () => edge)
vi.mock("@/lib/maintenance/gate", () => gate)
vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof Env>()),
  storefrontEnv: () => ({ NODE_ENV: "development" }),
}))

const { proxy } = await import("../proxy")

const ORIGIN = "http://localhost:8000"
const DESIGN = `sfl_01JABCDEF.to51q5.${"a".repeat(43)}`

const siteOf = (locales?: string[]) => ({
  indexing: true,
  canonicalHost: null,
  indexNowKey: null,
  shopName: "",
  maintenance: { enabled: false },
  tracking: { ga4: null, meta: null },
  ...(locales ? { locales } : {}),
})

const visit = (path: string, headers: Record<string, string> = {}, method = "GET") =>
  proxy(new NextRequest(`${ORIGIN}${path}`, { headers, method }))

const forwarded = (response: Response, name: string) =>
  response.headers.get(`x-middleware-request-${name}`)

beforeEach(() => {
  vi.clearAllMocks()
  storeCaches().busy.clear()
  edge.resolveForProxy.mockResolvedValue({ type: "not_found", path: null })
})

/** docs/24 B-2: `/en/...` while the shop has not turned English on (every shop's default). */
describe("the proxy with no language turned on", () => {
  beforeEach(() => {
    edge.edgeSite.mockResolvedValue(siteOf())
  })

  it("answers /en/... as any unknown address: resolved, reported, a 404, no language", async () => {
    const response = await visit("/en/cart")
    expect(response.status).toBe(404)
    expect(response.headers.get("x-middleware-rewrite")).toBe(`${ORIGIN}/_bulunamadi`)
    expect(edge.resolveForProxy).toHaveBeenCalledWith("/en/cart", null)
    expect(edge.reportNotFound).toHaveBeenCalled()
    expect(forwarded(response, "x-qt-locale")).toBeNull()
    expect(response.headers.get("x-robots-tag")).toBeNull()
  })

  it("lower-cases /en/... as any record's address", async () => {
    const response = await visit("/EN/Cart")
    expect(response.status).toBe(301)
    expect(response.headers.get("location")).toBe(`${ORIGIN}/en/cart`)
  })

  it("drops a language header the visitor sends", async () => {
    for (const path of ["/", "/sepet", "/en/cart"]) {
      const response = await visit(path, { "x-qt-locale": "en" })
      expect(forwarded(response, "x-qt-locale"), path).toBeNull()
      const names = response.headers.get("x-middleware-override-headers")?.split(",") ?? []
      expect(names, path).not.toContain("x-qt-locale")
    }
  })

  // `next.config.ts` drops X-Frame-Options under `/en/preview/` and loosens it under
  // `/en/checkout/return/` whatever the setting: off, the 404 there may be framed by nobody
  it("lets nobody frame a prefixed preview or payment return while the language is off", async () => {
    for (const path of ["/en/preview/x/quick-view", "/en/checkout/return"]) {
      const response = await visit(path)
      expect(response.status, path).toBe(404)
      expect(response.headers.get("content-security-policy"), path).toContain(
        "frame-ancestors 'none'"
      )
    }
  })
})

describe("the proxy with English turned on", () => {
  beforeEach(() => {
    edge.edgeSite.mockResolvedValue(siteOf(["en"]))
  })

  it("draws a system page with the Turkish folder, its language the proxy's, noindex", async () => {
    const response = await visit("/en/cart", { "accept-language": "tr-TR", cookie: "lang=tr" })
    expect(response.status).toBe(200)
    expect(response.headers.get("location")).toBeNull()
    expect(response.headers.get("x-middleware-rewrite")).toBe(`${ORIGIN}/sepet`)
    expect(forwarded(response, "x-qt-locale")).toBe("en")
    expect(forwarded(response, "x-qt-url")).toBe("/sepet")
    expect(response.headers.get("x-robots-tag")).toBe("noindex")
    expect(edge.resolveForProxy).not.toHaveBeenCalled()
  })

  it("keeps a page's query and a parameter's case", async () => {
    const response = await visit("/en/orders/order_01AbC?x=1")
    expect(response.headers.get("x-middleware-rewrite")).toBe(`${ORIGIN}/siparis/order_01AbC?x=1`)
    expect(forwarded(response, "x-qt-url")).toBe("/siparis/order_01AbC?x=1")
  })

  it("never takes the language from the visitor, on a Turkish page or under the prefix", async () => {
    const turkish = await visit("/sepet", { "x-qt-locale": "en" })
    expect(forwarded(turkish, "x-qt-locale")).toBeNull()
    expect(turkish.headers.get("x-robots-tag")).toBeNull()
    expect(turkish.headers.get("x-middleware-rewrite")).toBeNull()
    // A forged value under the prefix: the URL's language replaces it
    const english = await visit("/en/cart", { "x-qt-locale": "de" })
    expect(forwarded(english, "x-qt-locale")).toBe("en")
  })

  it("asks a record's address of the English registry only; not there: a 404 reporting nothing", async () => {
    for (const path of ["/en/urun/keten-gomlek", "/en/sepet", "/en/sale", "/en/cart/x"]) {
      const response = await visit(path)
      expect(response.status, path).toBe(404)
      expect(response.headers.get("x-middleware-rewrite"), path).toBe(`${ORIGIN}/_bulunamadi`)
      expect(response.headers.get("x-robots-tag"), path).toBe("noindex")
      expect(forwarded(response, "x-qt-locale"), path).toBe("en")
    }
    expect(edge.resolveForProxy.mock.calls).toEqual([
      ["/urun/keten-gomlek", null, "en"],
      ["/sale", null, "en"],
      ["/cart/x", null, "en"],
    ])
    expect(edge.reportNotFound).not.toHaveBeenCalled()
  })

  it("draws a record the English registry opened by the catch-all, its meta deciding robots", async () => {
    edge.resolveForProxy.mockResolvedValueOnce({
      type: "entity",
      path: "/product/linen-shirt",
      entity_type: "product",
      entity_id: "p_1",
    })
    const response = await visit("/en/product/linen-shirt")
    expect(response.headers.get("x-middleware-rewrite")).toBe(`${ORIGIN}/product/linen-shirt`)
    expect(forwarded(response, "x-qt-locale")).toBe("en")
    expect(forwarded(response, "x-qt-url")).toBe("/product/linen-shirt")
    expect(response.headers.get("x-robots-tag")).toBeNull()
    edge.resolveForProxy.mockResolvedValueOnce({
      type: "redirect",
      path: "/product/old",
      status: 301,
      location: "/product/linen-shirt",
    })
    const moved = await visit("/en/product/old")
    expect(moved.status).toBe(301)
    expect(moved.headers.get("location")).toBe(`${ORIGIN}/en/product/linen-shirt`)
  })

  it("normalises the prefix and a record's case, never a system page's token", async () => {
    const upper = await visit("/EN/cart/")
    expect(upper.status).toBe(301)
    expect(upper.headers.get("location")).toBe(`${ORIGIN}/en/cart`)
    const record = await visit("/en/Urun/X")
    expect(record.headers.get("location")).toBe(`${ORIGIN}/en/urun/x`)
    const token = await visit("/en/pay/pl_AbC.x.Y/")
    expect(token.headers.get("location")).toBe(`${ORIGIN}/en/pay/pl_AbC.x.Y`)
    expect(edge.resolveForProxy).not.toHaveBeenCalled()
  })

  it("holds a rate-limited crawler back on English pages as on Turkish ones", async () => {
    noteRateLimited(null, "30")
    for (const path of ["/en", "/en/shop", "/en/urun/x"]) {
      expect((await visit(path)).status, path).toBe(503)
    }
    expect((await visit("/en/cart")).status).toBe(200)
  })

  it("frames a payment's return by our own pages and a preview by the panel only", async () => {
    const back = await visit("/en/checkout/return")
    expect(back.headers.get("content-security-policy")).toContain("frame-ancestors 'self'")
    const checkout = await visit("/en/checkout")
    expect(checkout.headers.get("content-security-policy")).toContain("frame-ancestors 'none'")
    const preview = await visit(`/en/preview/${DESIGN}/quick-view?id=prod_01`)
    expect(preview.headers.get("x-middleware-rewrite")).toBe(
      `${ORIGIN}/onizleme/${DESIGN}/hizli-bakis?id=prod_01`
    )
    expect(forwarded(preview, "x-qt-layout-preview")).toBe(DESIGN)
    expect(preview.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(preview.headers.get("cache-control")).toBe("private, no-store")
    expect(preview.headers.get("content-security-policy")).toContain(
      "frame-ancestors http://localhost:5173"
    )
  })

  it("asks the maintenance gate about the page drawn, so its open paths stay open", async () => {
    await visit("/en/maintenance/enter?t=x")
    expect(gate.maintenanceGate).toHaveBeenCalledWith(
      expect.anything(),
      "/bakim/gir",
      expect.anything(),
      expect.anything()
    )
  })

  it("leaves Turkish pages exactly as they were", async () => {
    edge.resolveForProxy.mockResolvedValue({ type: "entity", path: "/urun/x" })
    const response = await visit("/urun/x")
    expect(response.status).toBe(200)
    expect(response.headers.get("x-middleware-rewrite")).toBeNull()
    expect(response.headers.get("x-robots-tag")).toBeNull()
    expect(forwarded(response, "x-qt-url")).toBe("/urun/x")
  })
})
