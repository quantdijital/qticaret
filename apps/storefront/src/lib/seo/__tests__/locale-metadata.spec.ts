import type { Metadata } from "next"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { enabledLocales, localesOf } from "@/lib/store-api/edge-locales"
import type { EdgeSite } from "@/lib/store-api/edge"

const page = vi.hoisted(() => ({ headers: new Headers(), resolvePath: vi.fn() }))
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(page.headers) }))
vi.mock("@/lib/store-api/requests", () => ({ resolvePath: page.resolvePath }))
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND")
  },
  permanentRedirect: vi.fn(),
  redirect: vi.fn(),
}))

const { localeMetadata, requestPrefixedLocale } = await import("../locale-metadata")
const { default: CatchAllPage, generateMetadata } = await import("../../../app/[...path]/page")

const LIST: Metadata = {
  title: { absolute: "Mağaza | Demo" },
  alternates: { canonical: "https://magaza.example/magaza" },
  robots: "index,follow",
  openGraph: { title: "Mağaza", url: "https://magaza.example/magaza", locale: "tr_TR" },
}

beforeEach(() => {
  vi.clearAllMocks()
  page.headers = new Headers()
  page.resolvePath.mockResolvedValue({ type: "entity", path: "/urun/x", entity_type: "product" })
})

describe("localeMetadata (docs/24 B-2)", () => {
  it("leaves a Turkish page's metadata as it is", async () => {
    expect(await requestPrefixedLocale()).toBeNull()
    expect(await localeMetadata(LIST)).toBe(LIST)
  })

  it("drops the canonical and og:url that name the Turkish page, and adds noindex", async () => {
    page.headers = new Headers({ "x-qt-locale": "en" })
    expect(await requestPrefixedLocale()).toBe("en")
    const metadata = await localeMetadata(LIST)
    expect(metadata.alternates).toBeNull()
    expect(metadata.robots).toBe("noindex,follow")
    expect(metadata.openGraph).toEqual({ title: "Mağaza", locale: "tr_TR" })
    expect(metadata.title).toEqual(LIST.title)
  })

  it("knows no language it has no pages for", async () => {
    page.headers = new Headers({ "x-qt-locale": "xx" })
    expect(await requestPrefixedLocale()).toBeNull()
    expect(await localeMetadata(LIST)).toBe(LIST)
  })
})

describe("the catch-all page under a prefixed language", () => {
  it("never asks the Turkish registry: a 404 with the not-found page's noindex", async () => {
    page.headers = new Headers({ "x-qt-url": "/yasal", "x-qt-locale": "en" })
    const params = Promise.resolve({ path: ["yasal"] })
    expect((await generateMetadata({ params })).robots).toBe("noindex,follow")
    await expect(CatchAllPage({ params })).rejects.toThrow("NEXT_NOT_FOUND")
    expect(page.resolvePath).not.toHaveBeenCalled()
  })
})

describe("the shop's storefront languages (edge, docs/24 B-2)", () => {
  it("are none unless the backend names a language the route map has", () => {
    expect(localesOf(undefined)).toEqual([])
    expect(localesOf("en")).toEqual([])
    expect(localesOf(["xx", 1, null, "EN", "tr"])).toEqual([])
    expect(localesOf(["en", "en", "xx"])).toEqual(["en"])
  })

  it("default to none on a site read without them", () => {
    expect(enabledLocales({} as EdgeSite)).toEqual([])
    expect(enabledLocales({ locales: ["en"] } as unknown as EdgeSite)).toEqual(["en"])
  })
})
