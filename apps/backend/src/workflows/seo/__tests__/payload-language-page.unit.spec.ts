import type { SeoShop, SeoSubject } from "../../../lib/seo/resolve"
import { resolveSeoPayload } from "../../../lib/seo/resolve"
import { servedTranslations } from "../../translations/store-reads"
import { postInLanguage } from "../payload-language"

jest.mock("../../translations/store-reads", () => ({ servedTranslations: jest.fn() }))

/**
 * docs/24 C8: an open content page's `seo` in English takes its language
 * row's words (title, excerpt; no Turkish summary, no blog trail) and, as
 * every kind, its own `/en` canonical and the pair with the Turkish page
 * once the shop has a host.
 */

const SUBJECT: SeoSubject = {
  kind: "page",
  path: "/en/about-us",
  name: "Hakkımızda",
  description: "Atölyemiz Denizli'de.",
  tokens: {},
  overrides: null,
  image: null,
  trail: [],
  article: {
    type: "WebPage",
    headline: "Hakkımızda",
    datePublished: null,
    dateModified: null,
    author: null,
    image: null,
  },
} as unknown as SeoSubject

const SHOP = {
  name: "Demo",
  canonicalHost: "magaza.example.com",
  indexing: true,
  locales: ["en"],
  xDefault: null,
  titleTemplates: {},
  descriptionTemplates: {},
} as unknown as SeoShop

const container = { resolve: jest.fn() }

describe("a content page's seo in English (docs/24 C8)", () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("takes the row's title and excerpt, measured as a page, with no trail", async () => {
    jest
      .mocked(servedTranslations)
      .mockResolvedValue(
        new Map([["cnt_1", { id: "cnt_1", title: "About us", excerpt: "Our workshop." }]])
      )
    const subject = await postInLanguage(container, SUBJECT, { id: "cnt_1", seo: null }, "en")
    expect(servedTranslations).toHaveBeenCalledWith(
      container,
      "content_entry",
      [{ id: "cnt_1", kind: "page" }],
      "en"
    )
    expect(subject).toMatchObject({
      name: "About us",
      description: "Our workshop.",
      trail: [],
      article: { headline: "About us" },
    })
    const seo = resolveSeoPayload(
      {
        ...(subject ?? SUBJECT),
        locale: "en",
        alternates: { tr: "/hakkimizda", en: "/about-us" },
      },
      SHOP
    )
    expect(seo.robots).toBe("index,follow")
    expect(seo.canonical).toBe("https://magaza.example.com/en/about-us")
    expect(seo.hreflang.map((link) => link.locale)).toEqual(expect.arrayContaining(["tr", "en"]))
    expect(JSON.stringify(seo)).not.toContain("Hakkımızda")
  })

  it("never takes the Turkish summary for a page without an excerpt", async () => {
    jest
      .mocked(servedTranslations)
      .mockResolvedValue(
        new Map([["cnt_1", { id: "cnt_1", title: "About us", body_summary: "Özet" }]])
      )
    const subject = await postInLanguage(container, SUBJECT, { id: "cnt_1", seo: null }, "en")
    expect(subject?.description).toBe("")
  })

  it("is null without an approved whole row", async () => {
    jest.mocked(servedTranslations).mockResolvedValue(new Map())
    expect(await postInLanguage(container, SUBJECT, { id: "cnt_1", seo: null }, "en")).toBeNull()
  })
})
