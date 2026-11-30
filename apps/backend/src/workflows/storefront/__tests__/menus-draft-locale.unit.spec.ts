import type { MenuSet } from "../../../lib/storefront/layout-menus"
import { resolveLinks } from "../menu-links"
import type { ResolvedLink } from "../menu-links"
import { draftMenusIn } from "../menus-localized"

/**
 * A draft's menu set in another storefront language (adr/0089 Ek C5): the
 * publication keeps each place's words (`replaceAllMenus`), so the preview
 * takes the live menu's words in the same place; a link they do not name
 * and a footer column without a heading there are left out, never shown in
 * Turkish.
 */

jest.mock("../menu-links", () => ({ resolveLinks: jest.fn() }))

const set: MenuSet = [
  {
    title: "Ana menü",
    location: "main",
    rank: 0,
    items: [
      {
        link: { kind: "category", target: "pcat_1", label: null },
        children: [{ kind: "product", target: "prod_1", label: "Şef bıçağı" }],
      },
      { link: { kind: "category", target: "pcat_9", label: "Yeni bölüm" }, children: [] },
      { link: { kind: "system", target: "blog", label: null }, children: [] },
    ],
  },
  {
    title: "Kurumsal",
    location: "footer",
    rank: 0,
    items: [{ link: { kind: "system", target: "home", label: null }, children: [] }],
  },
  {
    title: "Yardım",
    location: "footer",
    rank: 1,
    items: [{ link: { kind: "system", target: "home", label: null }, children: [] }],
  },
]

// The live menus: the header and the first footer column have English words
const live = [
  { id: "menu_main", location: "main", rank: 0 },
  { id: "menu_footer", location: "footer", rank: 0 },
]
const texts = [
  {
    id: "t1",
    menu_id: "menu_main",
    locale: "en",
    title: null,
    links: {
      "category:pcat_1": { label: "Knives", children: { "product:prod_1": { label: "Chef" } } },
    },
    translation_status: "approved",
    updated_by: null,
  },
  {
    id: "t2",
    menu_id: "menu_footer",
    locale: "en",
    title: "Company",
    links: {},
    translation_status: "approved",
    updated_by: null,
  },
]

const service = {
  listStorefrontMenus: jest.fn(() => Promise.resolve(live)),
  listStorefrontMenuTexts: jest.fn(() => Promise.resolve(texts)),
}
const container = { resolve: jest.fn(() => service) } as never

describe("a draft's menu set in another language", () => {
  beforeEach(() => {
    jest.mocked(resolveLinks).mockImplementation((_c, links) =>
      Promise.resolve(
        new Map(
          links.map((link): [string, ResolvedLink] => [
            link.id,
            {
              name: null,
              path: link.target ? `/en/${link.target}` : null,
              broken: false,
            },
          ])
        )
      )
    )
  })

  it("takes the words of the live menu in each place, in the language's paths", async () => {
    const shown = await draftMenusIn(container, set, "en")
    expect(service.listStorefrontMenuTexts).toHaveBeenCalledWith({ locale: "en" })
    expect(jest.mocked(resolveLinks).mock.calls[0]?.[2]).toBe("en")
    expect(shown).toEqual([
      {
        title: "",
        location: "main",
        rank: 0,
        items: [
          {
            label: "Knives",
            kind: "category",
            target: "pcat_1",
            path: "/en/pcat_1",
            children: [
              {
                label: "Chef",
                kind: "product",
                target: "prod_1",
                path: "/en/prod_1",
                children: [],
              },
            ],
          },
          // The storefront names its own page in the language
          { label: null, kind: "system", target: "blog", path: "/en/blog", children: [] },
        ],
      },
      {
        title: "Company",
        location: "footer",
        rank: 0,
        items: [{ label: null, kind: "system", target: "home", path: "/en/home", children: [] }],
      },
    ])
    // The new link and the second footer column have no English: left out, not in Turkish
    const words = JSON.stringify(shown)
    for (const turkish of ["Ana menü", "Kurumsal", "Yardım", "Şef", "Yeni bölüm"]) {
      expect(words).not.toContain(turkish)
    }
  })

  it("shows no menu at all when the language has no words yet", async () => {
    service.listStorefrontMenuTexts.mockResolvedValueOnce([])
    const shown = await draftMenusIn(container, set, "en")
    expect(shown.map((menu) => menu.items.map((link) => link.target))).toEqual([["blog"]])
  })
})
