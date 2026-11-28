import { NextRequest } from "next/server"
import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Resolution } from "@qticaret/types"
import type * as Env from "@/lib/env"
import { storeCaches } from "@/lib/store-api/registry"
import { CRAWL_VARIANTS, GOOGLEBOT_UA, forbiddenVary, hasAlternateLink } from "@/test/seo-crawl"
import nextConfig from "../../next.config"

const edge = vi.hoisted(() => ({
  edgeSite: vi.fn(),
  resolveForProxy: vi.fn(),
  reportNotFound: vi.fn(),
  backendFileResponse: vi.fn(),
}))
const page = vi.hoisted(() => ({ headers: new Headers(), resolvePath: vi.fn() }))
vi.mock("@/lib/store-api/edge", () => edge)
vi.mock("@/lib/store-api/requests", () => ({ resolvePath: page.resolvePath }))
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(page.headers) }))
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND")
  },
  permanentRedirect: vi.fn(),
  redirect: vi.fn(),
}))
vi.mock("@/lib/maintenance/gate", () => ({
  maintenanceGate: vi.fn(() => Promise.resolve({ blocked: null, bypassed: false })),
}))
vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof Env>()),
  storefrontEnv: () => ({ NODE_ENV: "production" }),
}))

const { proxy } = await import("../proxy")
const { default: CatchAllPage } = await import("../app/[...path]/page")

const HOST = "magaza.example"

const entity = (path: string, type: "product" | "product_category" | "post"): Resolution => ({
  type: "entity",
  path,
  entity_type: type,
  entity_id: `${type}_1`,
})

/**
 * What a page should answer Googlebot (docs/24 §9.1). `page`: on to the
 * page, 200; `file`: the backend's file (the sitemap); `not-found`: a 404,
 * never a redirect. Phase B adds the `/en` pages here as `page` rows.
 */
interface Row {
  path: string
  expect: "page" | "file" | "not-found"
  resolve?: Resolution
}

const ROWS: readonly Row[] = [
  { path: "/", expect: "page" },
  { path: "/urun/keten-gomlek", expect: "page", resolve: entity("/urun/keten-gomlek", "product") },
  {
    path: "/kategori/gomlekler",
    expect: "page",
    resolve: entity("/kategori/gomlekler", "product_category"),
  },
  { path: "/blog/keten-bakimi", expect: "page", resolve: entity("/blog/keten-bakimi", "post") },
  {
    path: "/kategori/gomlekler?sayfa=2",
    expect: "page",
    resolve: entity("/kategori/gomlekler", "product_category"),
  },
  { path: "/magaza?sayfa=2", expect: "page" },
  { path: "/sitemap.xml", expect: "file" },
  // No English storefront yet (docs/24 phase 0): a 404, not a redirect to the Turkish page
  { path: "/en", expect: "not-found" },
  { path: "/en/urun/keten-gomlek", expect: "not-found" },
]

const requestOf = (path: string, headers: Record<string, string>) =>
  new NextRequest(`https://${HOST}${path}`, {
    headers: { host: HOST, "user-agent": GOOGLEBOT_UA, ...headers },
  })

/** The parts of the proxy's answer a search engine or a cache sees. */
async function outcomeOf(path: string, headers: Record<string, string>) {
  const response = await proxy(requestOf(path, headers))
  const read = (name: string) => response.headers.get(name)
  return {
    status: response.status,
    location: read("location"),
    rewrite: read("x-middleware-rewrite"),
    link: read("link"),
    vary: read("vary"),
    robots: read("x-robots-tag"),
    cacheControl: read("cache-control"),
    // The address the page renders (`x-qt-url`), whatever the request's headers
    url: read("x-middleware-request-x-qt-url"),
    body: await response.text(),
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  storeCaches().busy.clear()
  edge.edgeSite.mockResolvedValue({
    indexing: true,
    canonicalHost: HOST,
    indexNowKey: null,
    shopName: "Demo Mağaza",
    maintenance: { enabled: false },
    tracking: { ga4: null, meta: null },
  })
  edge.resolveForProxy.mockImplementation((address: string) => {
    const row = ROWS.find((each) => each.path === address)
    return Promise.resolve(row?.resolve ?? { type: "not_found", path: null })
  })
  edge.backendFileResponse.mockImplementation(
    () =>
      new Response("<urlset/>", {
        headers: { "content-type": "application/xml", "cache-control": "public, max-age=300" },
      })
  )
  page.resolvePath.mockResolvedValue({ type: "not_found", path: null })
})

describe.each(ROWS)("Googlebot at $path", (row) => {
  it("gets the same answer whatever its language headers, cookies or forwarded host", async () => {
    const [baseline, ...others] = await Promise.all(
      CRAWL_VARIANTS.map((variant) => outcomeOf(row.path, variant.headers))
    )
    others.forEach((outcome, index) => {
      expect(outcome, CRAWL_VARIANTS[index + 1]?.name).toEqual(baseline)
    })
  })

  it("is never redirected, gets no hreflang header and no language in Vary", async () => {
    for (const variant of CRAWL_VARIANTS) {
      const outcome = await outcomeOf(row.path, variant.headers)
      expect(outcome.location, variant.name).toBeNull()
      expect(outcome.status, variant.name).not.toBeOneOf([301, 302, 303, 307, 308])
      expect(hasAlternateLink(outcome.link), variant.name).toBe(false)
      expect(forbiddenVary(outcome.vary), variant.name).toEqual([])
    }
  })

  it(`answers as a ${row.expect}`, async () => {
    const outcome = await outcomeOf(row.path, {})
    switch (row.expect) {
      case "page":
        expect(outcome.status).toBe(200)
        expect(outcome.rewrite).toBeNull()
        expect(outcome.robots).toBeNull()
        expect(outcome.url).toBe(row.path)
        break
      case "file":
        expect(outcome.status).toBe(200)
        expect(edge.backendFileResponse).toHaveBeenCalledWith(
          "/store/seo/sitemaps/sitemap.xml",
          null
        )
        break
      case "not-found":
        await expectNotFound(outcome)
        break
    }
  })
})

/**
 * A 404 either from the proxy (resolve found nothing) or from the page,
 * should the proxy pass a reserved root (`en`, docs/24 PR 0-1) on to it.
 */
async function expectNotFound(outcome: Awaited<ReturnType<typeof outcomeOf>>) {
  if (outcome.status === 404) {
    expect(outcome.rewrite).toBe(`https://${HOST}/_bulunamadi`)
    return
  }
  expect(outcome.status).toBe(200)
  page.headers = new Headers({ "x-qt-url": outcome.url ?? "/" })
  const segments = (outcome.url ?? "/").split("?")[0]?.split("/").filter(Boolean) ?? []
  await expect(CatchAllPage({ params: Promise.resolve({ path: segments }) })).rejects.toThrow(
    "NEXT_NOT_FOUND"
  )
}

describe("next.config's own headers for Googlebot", () => {
  it("add no redirect, no hreflang Link and no language in Vary on any sample page", async () => {
    for (const row of ROWS) {
      for (const variant of CRAWL_VARIANTS) {
        const response = await unstable_getResponseFromNextConfig({
          url: `https://${HOST}${row.path}`,
          nextConfig,
          headers: { host: HOST, "user-agent": GOOGLEBOT_UA, ...variant.headers },
        })
        const label = `${row.path} ${variant.name}`
        expect(response.headers.get("location"), label).toBeNull()
        expect(hasAlternateLink(response.headers.get("link")), label).toBe(false)
        expect(forbiddenVary(response.headers.get("vary")), label).toEqual([])
      }
    }
  })
})
