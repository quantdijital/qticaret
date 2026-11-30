import { NextRequest } from "next/server"
import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Resolution } from "@qticaret/types"
import type * as Env from "@/lib/env"
import { storeCaches } from "@/lib/store-api/registry"
import { CRAWL_VARIANTS, GOOGLEBOT_UA, forbiddenVary, hasAlternateLink } from "@/test/seo-crawl"
import { RESOLVED } from "@/lib/seo/__tests__/fixtures/tr-seo-pages"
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
const { default: CatchAllPage, generateMetadata } = await import("../app/[...path]/page")

const HOST = "magaza.example"

const entity = (
  path: string,
  type:
    | "product"
    | "product_category"
    | "product_collection"
    | "brand"
    | "landing"
    | "post"
    | "post_category"
    | "post_author"
    | "page"
): Resolution => ({
  type: "entity",
  path,
  entity_type: type,
  entity_id: `${type}_1`,
})

/**
 * What a page should answer Googlebot (docs/24 §9.1). `page`: on to the
 * page, 200; `file`: the backend's file (the sitemap); `not-found`: a 404,
 * never a redirect; `localized`: a turned-on language's page (docs/24 B-2),
 * 200, drawn by the Turkish folder route `page`, `noindex`; `record`: a
 * record the index gate opened in that language (C8), 200, drawn by the
 * catch-all at `page`, no blanket `noindex`; `gated`: a storefront page
 * drawn wholly in that language (C8), 200, drawn by the Turkish folder route
 * `page`, no blanket `noindex` (its meta gates it). `english`: the shop turned
 * English on (off by default, as every shop today).
 */
interface Row {
  path: string
  expect: "page" | "file" | "not-found" | "localized" | "record" | "gated"
  resolve?: Resolution
  english?: boolean
  page?: string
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
  { path: "/robots.txt", expect: "file" },
  // Another language's sitemap files carry its code (docs/24 B-5, K20)
  { path: "/sitemap-products-en-1.xml", expect: "file", english: true },
  // English off (every shop's default): a 404, not a redirect to the Turkish page
  { path: "/en", expect: "not-found" },
  { path: "/en/cart", expect: "not-found" },
  { path: "/en/urun/keten-gomlek", expect: "not-found" },
  // English on (docs/24 B-2): the system pages, noindex; a record has no English address yet
  { path: "/en", expect: "localized", english: true, page: "/" },
  { path: "/en/cart", expect: "localized", english: true, page: "/sepet" },
  { path: "/en/shop?page=2", expect: "localized", english: true, page: "/magaza?page=2" },
  { path: "/en/account/login", expect: "localized", english: true, page: "/hesap/giris" },
  { path: "/en/urun/keten-gomlek", expect: "not-found", english: true },
  { path: "/en/sale", expect: "not-found", english: true },
  // An English-complete product (C8): its own English registry's page, open to the index
  {
    path: "/en/urun/linen-shirt",
    expect: "record",
    english: true,
    page: "/urun/linen-shirt",
    resolve: entity("/urun/linen-shirt", "product"),
  },
  // An English-complete brand and landing page (C8): the same flow, by their own English addresses
  {
    path: "/en/marka/forge",
    expect: "record",
    english: true,
    page: "/marka/forge",
    resolve: entity("/marka/forge", "brand"),
  },
  {
    path: "/en/red-knives",
    expect: "record",
    english: true,
    page: "/red-knives",
    resolve: entity("/red-knives", "landing"),
  },
  // An English blog archive and author page (C8): the same flow, under the English blog words
  {
    path: "/en/blog/category/care",
    expect: "record",
    english: true,
    page: "/blog/category/care",
    resolve: entity("/blog/category/care", "post_category"),
  },
  {
    path: "/en/blog/author/ayse",
    expect: "record",
    english: true,
    page: "/blog/author/ayse",
    resolve: entity("/blog/author/ayse", "post_author"),
  },
  // The English blog index (C8): left to its meta, open only while a post is open in English
  { path: "/en/blog", expect: "gated", english: true, page: "/blog" },
  { path: "/en/blog?sayfa=2", expect: "gated", english: true, page: "/blog?sayfa=2" },
  // A content page whole in English, its row and its design (C8): open; one that is not is
  // no page there (the backend's resolve answers not found)
  {
    path: "/en/about-us",
    expect: "record",
    english: true,
    page: "/about-us",
    resolve: entity("/about-us", "page"),
  },
  { path: "/en/hakkimizda", expect: "not-found", english: true },
  // The Turkish pages answer as before with English on
  { path: "/", expect: "page", english: true },
  {
    path: "/urun/keten-gomlek",
    expect: "page",
    english: true,
    resolve: entity("/urun/keten-gomlek", "product"),
  },
  { path: "/sepet", expect: "page", english: true },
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
    // The page's language (`x-qt-locale`): the proxy's only, never the visitor's
    locale: read("x-middleware-request-x-qt-locale"),
    body: await response.text(),
  }
}

const siteOf = (english: boolean) => ({
  indexing: true,
  canonicalHost: HOST,
  indexNowKey: null,
  shopName: "Demo Mağaza",
  maintenance: { enabled: false },
  tracking: { ga4: null, meta: null },
  ...(english ? { locales: ["en"] } : {}),
})

beforeEach(() => {
  vi.clearAllMocks()
  storeCaches().busy.clear()
  edge.edgeSite.mockResolvedValue(siteOf(false))
  // A prefixed address is asked of its own language's registry (C8): a Turkish row never answers it
  edge.resolveForProxy.mockImplementation(
    (address: string, _visitor: string | null, locale: string | null = null) => {
      const row = ROWS.find((each) => each.path === (locale ? `/${locale}${address}` : address))
      return Promise.resolve(row?.resolve ?? { type: "not_found", path: null })
    }
  )
  edge.backendFileResponse.mockImplementation(
    () =>
      new Response("<urlset/>", {
        headers: { "content-type": "application/xml", "cache-control": "public, max-age=300" },
      })
  )
  page.resolvePath.mockResolvedValue({ type: "not_found", path: null })
})

describe.each(ROWS.map((row) => ({ english: false, ...row })))(
  "Googlebot at $path, English on: $english",
  (row) => {
    beforeEach(() => {
      edge.edgeSite.mockResolvedValue(siteOf(row.english))
    })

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
            row.path === "/robots.txt" ? "/store/seo/robots" : `/store/seo/sitemaps${row.path}`,
            null
          )
          break
        case "not-found":
          await expectNotFound(outcome)
          if (row.english) {
            // Nothing in the Turkish 404 list, nothing asked of the Turkish registry, out of the index
            expect(outcome.robots).toBe("noindex")
            for (const call of edge.resolveForProxy.mock.calls) {
              expect(call[2]).toBe("en")
            }
            expect(edge.reportNotFound).not.toHaveBeenCalled()
          } else {
            expect(outcome.locale).toBeNull()
          }
          break
        case "localized":
          expect(outcome.status).toBe(200)
          expect(outcome.rewrite).toBe(`https://${HOST}${row.page ?? ""}`)
          expect(outcome.robots).toBe("noindex")
          expect(outcome.url).toBe(row.page)
          expect(outcome.locale).toBe("en")
          expect(edge.resolveForProxy).not.toHaveBeenCalled()
          break
        case "gated":
          expect(outcome.status).toBe(200)
          expect(outcome.rewrite).toBe(`https://${HOST}${row.page ?? ""}`)
          expect(outcome.robots).toBeNull()
          expect(outcome.url).toBe(row.page)
          expect(outcome.locale).toBe("en")
          expect(edge.resolveForProxy).not.toHaveBeenCalled()
          break
        case "record":
          // Asked of the English registry only; its own meta (the gate's) decides the index
          expect(outcome.status).toBe(200)
          expect(outcome.rewrite).toBe(`https://${HOST}${row.page ?? ""}`)
          expect(outcome.robots).toBeNull()
          expect(outcome.url).toBe(row.page)
          expect(outcome.locale).toBe("en")
          expect(edge.resolveForProxy.mock.calls.map((call): unknown => call[2])).toEqual(["en"])
          expect(edge.reportNotFound).not.toHaveBeenCalled()
          break
      }
      if (row.expect === "page") {
        expect(outcome.locale).toBeNull()
      }
    })
  }
)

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

describe("the Turkish pages' <head> with English off (docs/24 B-5, K6)", () => {
  it("names no language version: no hreflang on any sample page", async () => {
    const answers: Record<string, Resolution> = { ...RESOLVED }
    page.resolvePath.mockImplementation((address: string) =>
      Promise.resolve(answers[address] ?? { type: "not_found", path: null })
    )
    const paths = ROWS.filter((row) => row.expect === "page" && row.resolve && !row.english)
    expect(paths.length).toBeGreaterThan(2)
    for (const row of paths) {
      page.headers = new Headers({ "x-qt-url": row.path })
      const segments = row.path.split("?")[0]?.split("/").filter(Boolean) ?? []
      const metadata = await generateMetadata({ params: Promise.resolve({ path: segments }) })
      expect(metadata.alternates?.canonical, row.path).toBeTruthy()
      expect(metadata.alternates?.languages, row.path).toBeUndefined()
    }
  })
})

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
