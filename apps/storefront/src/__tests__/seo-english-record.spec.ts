import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Resolution, SeoPayload } from "@qticaret/types"
import { HOST, RESOLVED } from "@/lib/seo/__tests__/fixtures/tr-seo-pages"

const page = vi.hoisted(() => ({ headers: new Headers(), resolvePath: vi.fn() }))
vi.mock("@/lib/store-api/requests", () => ({ resolvePath: page.resolvePath }))
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(page.headers) }))
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND")
  },
  permanentRedirect: vi.fn(),
  redirect: vi.fn(),
}))

const { generateMetadata } = await import("../app/[...path]/page")

const url = (path: string) => `https://${HOST}${path}`
const TR_PATH = "/urun/keten-gomlek"
const EN_PATH = "/urun/linen-shirt"
/** The pair the backend gives both pages once the gate opened the product in English (B-5). */
const PAIR: SeoPayload["hreflang"] = [
  { locale: "tr", url: url(TR_PATH) },
  { locale: "en", url: url(`/en${EN_PATH}`) },
  { locale: "x-default", url: url(TR_PATH) },
]

const turkish = RESOLVED[TR_PATH] as Extract<Resolution, { type: "entity" }> & { seo: SeoPayload }
const turkishSeo = turkish.seo

/** The English page's own `seo`: its words, its canonical under `/en`, the pair. */
const ENGLISH: Resolution = {
  ...turkish,
  path: EN_PATH,
  seo: {
    ...turkishSeo,
    title: "Linen Shirt | Demo Mağaza",
    description: "Pure linen, hand-stitched.",
    canonical: url(`/en${EN_PATH}`),
    robots: "index,follow",
    hreflang: PAIR,
  },
}

/** The page's metadata as the catch-all prints it for `path`, drawn in `locale`. */
async function metadataAt(path: string, locale: string | null, answer: Resolution) {
  page.headers = new Headers({ "x-qt-url": path, ...(locale ? { "x-qt-locale": locale } : {}) })
  page.resolvePath.mockResolvedValue(answer)
  const segments = path.split("/").filter(Boolean)
  return generateMetadata({ params: Promise.resolve({ path: segments }) })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("an English-complete product (docs/24 C8, K6)", () => {
  it("is indexed under /en with its own canonical and the reciprocal hreflang pair", async () => {
    const english = await metadataAt(EN_PATH, "en", ENGLISH)
    expect(english.robots).toBe("index,follow")
    expect(english.alternates?.canonical).toBe(url(`/en${EN_PATH}`))
    expect(english.alternates?.languages).toEqual({
      tr: url(TR_PATH),
      en: url(`/en${EN_PATH}`),
      "x-default": url(TR_PATH),
    })
    const tr = await metadataAt(TR_PATH, null, {
      ...turkish,
      seo: { ...turkishSeo, hreflang: PAIR },
    })
    // Each names the other: the Turkish page's English link is the English page's canonical
    expect((tr.alternates?.languages as Record<string, string>)["en"]).toBe(
      english.alternates?.canonical
    )
    expect((english.alternates?.languages as Record<string, string>)["tr"]).toBe(
      tr.alternates?.canonical
    )
  })

  it("changes the Turkish page by its hreflang alone (K23)", async () => {
    const off = await metadataAt(TR_PATH, null, turkish)
    const on = await metadataAt(TR_PATH, null, {
      ...turkish,
      seo: { ...turkishSeo, hreflang: PAIR },
    })
    expect(off.alternates?.languages).toBeUndefined()
    expect(on.alternates?.languages).toBeDefined()
    const { alternates: offAlternates, ...offRest } = off
    const { alternates: onAlternates, ...onRest } = on
    expect(onRest).toEqual(offRest)
    expect(onAlternates?.canonical).toBe(offAlternates?.canonical)
  })
})

describe("the other record kinds under /en (docs/24 C8)", () => {
  const asKind = (entity_type: string) => ({ ...ENGLISH, entity_type }) as Resolution

  it("indexes an English-complete brand and landing page by their own canonical", async () => {
    for (const kind of ["brand", "landing"]) {
      const metadata = await metadataAt(EN_PATH, "en", asKind(kind))
      expect(metadata.robots).toBe("index,follow")
      expect(metadata.alternates?.canonical).toBe(url(`/en${EN_PATH}`))
    }
  })

  it("keeps content pages, blog archives and authors a 404 there, whatever the registry says", async () => {
    for (const kind of ["page", "post_category", "post_tag", "post_author"]) {
      const metadata = await metadataAt(EN_PATH, "en", asKind(kind))
      expect(metadata.robots).toBe("noindex,follow")
      expect(metadata.alternates).toBeUndefined()
    }
  })
})
