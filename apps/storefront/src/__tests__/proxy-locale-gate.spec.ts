import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type * as Env from "@/lib/env"
import { storeCaches } from "@/lib/store-api/registry"

/**
 * docs/24 C8: the proxy's blanket `X-Robots-Tag: noindex` under `/en`
 * stays on every page but the storefront's own pages drawn wholly in the
 * language (`LOCALIZED_PAGE_KINDS`), whose meta gates them page by page.
 */

const edge = vi.hoisted(() => ({
  edgeSite: vi.fn(),
  resolveForProxy: vi.fn(),
  reportNotFound: vi.fn(),
  backendFileResponse: vi.fn(),
}))
const kinds = vi.hoisted(() => ({ en: [] as string[] }))
vi.mock("@/lib/store-api/edge", () => edge)
vi.mock("@/lib/maintenance/gate", () => ({
  maintenanceGate: () => Promise.resolve({ blocked: null, bypassed: false }),
}))
vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof Env>()),
  storefrontEnv: () => ({ NODE_ENV: "development" }),
}))
vi.mock("@qticaret/types/locale", async (original) => ({
  ...(await original<object>()),
  LOCALIZED_PAGE_KINDS: kinds,
}))

const { proxy } = await import("../proxy")

const ORIGIN = "http://localhost:8000"

const visit = (path: string) => proxy(new NextRequest(`${ORIGIN}${path}`))

beforeEach(() => {
  vi.clearAllMocks()
  storeCaches().busy.clear()
  kinds.en = []
  edge.resolveForProxy.mockResolvedValue({ type: "not_found", path: null })
  edge.edgeSite.mockResolvedValue({
    indexing: true,
    canonicalHost: null,
    indexNowKey: null,
    shopName: "",
    maintenance: { enabled: false },
    tracking: { ga4: null, meta: null },
    locales: ["en"],
  })
})

describe("the proxy's noindex under /en through the index gate (docs/24 C8)", () => {
  it("keeps it on every English page while English draws no page (today)", async () => {
    for (const path of ["/en", "/en/shop", "/en/cart"]) {
      expect((await visit(path)).headers.get("x-robots-tag"), path).toBe("noindex")
    }
  })

  it("leaves a drawn storefront page to its meta, and only that", async () => {
    kinds.en = ["shop", "home"]
    expect((await visit("/en/shop")).headers.get("x-robots-tag")).toBeNull()
    expect((await visit("/en/shop?sayfa=2")).headers.get("x-robots-tag")).toBeNull()
    expect((await visit("/en")).headers.get("x-robots-tag")).toBeNull()
    // Not one of the storefront's own indexable pages, or not drawn: the header stays
    expect((await visit("/en/cart")).headers.get("x-robots-tag")).toBe("noindex")
    expect((await visit("/en/brands")).headers.get("x-robots-tag")).toBe("noindex")
    // A record has no English page drawn: its 404, noindex
    const record = await visit("/en/urun/keten-gomlek")
    expect(record.status).toBe(404)
    expect(record.headers.get("x-robots-tag")).toBe("noindex")
  })

  it("leaves the English blog index to its meta (open only while a post is)", async () => {
    kinds.en = ["blog"]
    expect((await visit("/en/blog")).headers.get("x-robots-tag")).toBeNull()
    expect((await visit("/en/shop")).headers.get("x-robots-tag")).toBe("noindex")
  })

  it("leaves the Turkish pages without the header whatever English draws", async () => {
    kinds.en = ["shop"]
    expect((await visit("/magaza")).headers.get("x-robots-tag")).toBeNull()
  })
})
