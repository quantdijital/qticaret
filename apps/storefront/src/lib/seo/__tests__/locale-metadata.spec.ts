import type { Metadata } from "next"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { enabledLocales, localesOf } from "@/lib/store-api/edge-locales"
import type { EdgeSite } from "@/lib/store-api/edge"
import type * as Locale from "@qticaret/types/locale"

const page = vi.hoisted(() => ({
  headers: new Headers(),
  resolvePath: vi.fn(),
  siteSeo: vi.fn(),
  storefrontLayout: vi.fn(),
  blogPostCountIn: vi.fn(),
  kinds: { en: [] as string[] },
}))
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(page.headers) }))
vi.mock("@/lib/store-api/requests", () => ({
  resolvePath: page.resolvePath,
  siteSeo: page.siteSeo,
  storefrontLayout: page.storefrontLayout,
  blogPostCountIn: page.blogPostCountIn,
}))
vi.mock("@qticaret/types/locale", async (original) => ({
  ...(await original<object>()),
  LOCALIZED_PAGE_KINDS: page.kinds,
}))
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
  page.kinds.en = []
  page.siteSeo.mockResolvedValue({ storefront_locales: ["en"], hreflang_x_default: null })
  page.storefrontLayout.mockResolvedValue(layoutWhole(true))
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
    expect(metadata.openGraph).toEqual({ title: "Mağaza", locale: "en_US" })
    expect(metadata.title).toEqual(LIST.title)
  })

  it("knows no language it has no pages for", async () => {
    page.headers = new Headers({ "x-qt-locale": "xx" })
    expect(await requestPrefixedLocale()).toBeNull()
    expect(await localeMetadata(LIST)).toBe(LIST)
  })
})

// The design in English as the backend reads it (adr/0089 Ek C5): its frame whole or not
function layoutWhole(shell: boolean) {
  return {
    translation: {
      locale: "en",
      pages: { shell, home: shell, product: false, category: false, pages: {} },
      incomplete: [],
    },
  }
}

describe("localeMetadata with the storefront's own page (docs/24 C8)", () => {
  const PAIR = {
    tr: "https://magaza.example/magaza",
    en: "https://magaza.example/en/shop",
    "x-default": "https://magaza.example/en/shop",
  }

  it("changes nothing, and reads no design, while English draws no page (today)", async () => {
    expect(await localeMetadata(LIST, "shop")).toBe(LIST)
    page.headers = new Headers({ "x-qt-locale": "en" })
    expect((await localeMetadata(LIST, "shop")).robots).toBe("noindex,follow")
    expect(page.storefrontLayout).not.toHaveBeenCalled()
  })

  it("opens a drawn, whole page: hreflang on Turkish, own canonical under /en", async () => {
    page.kinds.en = ["shop"]
    expect((await localeMetadata(LIST, "shop")).alternates).toEqual({
      canonical: "https://magaza.example/magaza",
      languages: PAIR,
    })
    page.headers = new Headers({ "x-qt-locale": "en" })
    const english = await localeMetadata(
      { ...LIST, alternates: { canonical: "https://magaza.example/en/shop" } },
      "shop"
    )
    expect(english.robots).toBe("index,follow")
    expect(english.alternates).toEqual({
      canonical: "https://magaza.example/en/shop",
      languages: PAIR,
    })
  })

  it("keeps a drawn page closed while its design is not whole, or the language is off", async () => {
    page.kinds.en = ["shop"]
    page.storefrontLayout.mockResolvedValue(layoutWhole(false))
    expect(await localeMetadata(LIST, "shop")).toBe(LIST)
    page.storefrontLayout.mockResolvedValue(layoutWhole(true))
    page.siteSeo.mockResolvedValue({ storefront_locales: [] })
    expect(await localeMetadata(LIST, "shop")).toBe(LIST)
    page.headers = new Headers({ "x-qt-locale": "en" })
    expect((await localeMetadata(LIST, "shop")).robots).toBe("noindex,follow")
  })
})

describe("the blog index through the gate (docs/24 C8)", () => {
  const BLOG: Metadata = {
    title: { absolute: "Blog | Demo" },
    alternates: { canonical: "https://magaza.example/blog" },
    robots: "index,follow",
  }
  const ENGLISH: Metadata = {
    ...BLOG,
    alternates: { canonical: "https://magaza.example/en/blog" },
  }
  const PAIR = {
    tr: "https://magaza.example/blog",
    en: "https://magaza.example/en/blog",
    "x-default": "https://magaza.example/en/blog",
  }

  it("is drawn in English by the real list, beside the records", async () => {
    const { LOCALIZED_PAGE_KINDS } = await vi.importActual<typeof Locale>("@qticaret/types/locale")
    expect(LOCALIZED_PAGE_KINDS.en).toContain("blog")
  })

  it("stays closed while no post is open in English: noindex, no hreflang", async () => {
    page.kinds.en = ["blog"]
    page.blogPostCountIn.mockResolvedValue(0)
    expect(await localeMetadata(BLOG, "blog")).toBe(BLOG)
    page.headers = new Headers({ "x-qt-locale": "en" })
    const english = await localeMetadata(ENGLISH, "blog")
    expect(english.robots).toBe("noindex,follow")
    expect(english.alternates).toBeNull()
    expect(page.blogPostCountIn).toHaveBeenCalledWith("en")
  })

  it("opens with one English post: index, own canonical, the pair both ways", async () => {
    page.kinds.en = ["blog"]
    page.blogPostCountIn.mockResolvedValue(1)
    expect((await localeMetadata(BLOG, "blog")).alternates).toEqual({
      canonical: "https://magaza.example/blog",
      languages: PAIR,
    })
    page.headers = new Headers({ "x-qt-locale": "en" })
    const english = await localeMetadata(ENGLISH, "blog")
    expect(english.robots).toBe("index,follow")
    expect(english.alternates).toEqual({
      canonical: "https://magaza.example/en/blog",
      languages: PAIR,
    })
  })

  it("pairs page N only while English has that many pages", async () => {
    page.kinds.en = ["blog"]
    page.blogPostCountIn.mockResolvedValue(12)
    const second: Metadata = {
      ...BLOG,
      alternates: { canonical: "https://magaza.example/blog?sayfa=2" },
    }
    expect(await localeMetadata(second, "blog")).toBe(second)
    page.blogPostCountIn.mockResolvedValue(13)
    expect((await localeMetadata(second, "blog")).alternates).toEqual({
      canonical: "https://magaza.example/blog?sayfa=2",
      languages: {
        tr: "https://magaza.example/blog?sayfa=2",
        en: "https://magaza.example/en/blog?sayfa=2",
        "x-default": "https://magaza.example/en/blog?sayfa=2",
      },
    })
  })

  it("asks no count for another page, nor while the design is not whole", async () => {
    page.kinds.en = ["shop", "blog"]
    await localeMetadata(LIST, "shop")
    expect(page.blogPostCountIn).not.toHaveBeenCalled()
    page.storefrontLayout.mockResolvedValue(layoutWhole(false))
    page.blogPostCountIn.mockResolvedValue(5)
    expect(await localeMetadata(BLOG, "blog")).toBe(BLOG)
  })
})

describe("the catch-all page under a prefixed language", () => {
  it("asks the language's registry; a kind not drawn wholly there is a 404 (K10, K22)", async () => {
    page.headers = new Headers({ "x-qt-url": "/product/x", "x-qt-locale": "en" })
    const params = Promise.resolve({ path: ["product", "x"] })
    // `product` not among the kinds drawn in English: not found, whatever the registry holds
    expect((await generateMetadata({ params })).robots).toBe("noindex,follow")
    await expect(CatchAllPage({ params })).rejects.toThrow("NEXT_NOT_FOUND")
    expect(page.resolvePath).toHaveBeenCalledWith("/product/x")
    page.resolvePath.mockResolvedValue({ type: "not_found", path: null })
    page.kinds.en = ["product"]
    await expect(CatchAllPage({ params })).rejects.toThrow("NEXT_NOT_FOUND")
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
