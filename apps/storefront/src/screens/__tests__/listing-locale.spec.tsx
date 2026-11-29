import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { Resolution } from "@qticaret/types"
import { pageAnswer } from "@/test/preset-lock/fake-page-api"
import { PAGE_CATEGORY, PAGE_CATEGORY_PATH } from "@/test/preset-lock/fixture-pages"
import { allPresets } from "@/test/preset-lock/presets"
import { presetAnswer } from "@/test/preset-lock/store-layout"
import { store } from "@/test/preset-lock/store-mock"

// A record listing drawn under `/en` (docs/24 C8): the proxy hands it its path without the
// prefix, the language in `x-qt-locale`; its sort, filter and page links keep the prefix

vi.mock("@/lib/store-api/server", () => import("@/test/preset-lock/store-mock"))
const request = vi.hoisted(() => ({ headers: new Headers() }))
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(request.headers),
  cookies: () => Promise.resolve({ get: () => undefined, getAll: () => [], has: () => false }),
}))

const { ListingScreen, ownUrl } = await import("../listing")

const ORIGIN = "https://ornek.example.com"

const page: Extract<Resolution, { type: "entity" }> = {
  type: "entity",
  path: PAGE_CATEGORY_PATH,
  entity_type: "product_category",
  entity_id: PAGE_CATEGORY,
  seo: null,
}

/** The listing as the catch-all route draws it, its async content called with the screen's props. */
async function listingHtml(address: string): Promise<string> {
  const screen = await ListingScreen({ page, url: new URL(`${ORIGIN}${address}`) })
  const content = screen.type as (props: unknown) => Promise<ReactElement>
  return renderToStaticMarkup(await content(screen.props))
}

/** The page's own links: those to its path, with a query (sort, filter, page) or not. */
const ownLinks = (html: string, path: string): string[] =>
  [...html.matchAll(/(?:href|action)="([^"]*)"/g)]
    .map((match) => (match[1] ?? "").replaceAll("&amp;", "&"))
    .filter((href) => href.split("?")[0]?.endsWith(path))

beforeAll(() => {
  vi.stubEnv("MEDUSA_BACKEND_URL", "http://backend.test")
  vi.stubEnv("STOREFRONT_ORIGIN", ORIGIN)
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-15T09:00:00.000Z") })
  store.answer = pageAnswer
  const first = allPresets()[0]
  if (first) {
    store.layout = presetAnswer(first.preset).layout
  }
})

afterAll(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

beforeEach(() => {
  request.headers = new Headers({ "x-qt-url": PAGE_CATEGORY_PATH })
})

describe("ownUrl", () => {
  it("keeps a Turkish page's address as it came", () => {
    const url = new URL(`${ORIGIN}${PAGE_CATEGORY_PATH}?sirala=fiyat-artan`)
    expect(ownUrl(url, "tr")).toBe(url)
  })

  it("puts a prefixed language's page under its prefix, the query kept", () => {
    const url = new URL(`${ORIGIN}${PAGE_CATEGORY_PATH}?sirala=fiyat-artan&sayfa=2`)
    const own = ownUrl(url, "en")
    expect(`${own.pathname}${own.search}`).toBe(
      `/en${PAGE_CATEGORY_PATH}?sirala=fiyat-artan&sayfa=2`
    )
    expect(url.pathname).toBe(PAGE_CATEGORY_PATH)
  })
})

describe("a record listing's sort, filter and page links (docs/24 C8)", () => {
  it("keeps them under /en on an English page", async () => {
    request.headers.set("x-qt-locale", "en")
    const html = await listingHtml(`${PAGE_CATEGORY_PATH}?sayfa=2`)
    const links = ownLinks(html, PAGE_CATEGORY_PATH)
    // Sorts, filters, the price form and the pages, each at the prefixed address
    expect(links.filter((href) => href.includes("sirala=")).length).toBeGreaterThan(0)
    expect(links.filter((href) => href.includes("sayfa=")).length).toBeGreaterThan(0)
    expect(links.length).toBeGreaterThan(3)
    expect(links.filter((href) => !href.startsWith(`/en${PAGE_CATEGORY_PATH}`))).toEqual([])
  })

  it("leaves them unprefixed on a Turkish page", async () => {
    const html = await listingHtml(`${PAGE_CATEGORY_PATH}?sayfa=2`)
    const links = ownLinks(html, PAGE_CATEGORY_PATH)
    expect(links.length).toBeGreaterThan(3)
    expect(links.filter((href) => !href.startsWith(PAGE_CATEGORY_PATH))).toEqual([])
  })
})
