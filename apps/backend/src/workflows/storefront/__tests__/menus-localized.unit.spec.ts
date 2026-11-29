import { localizedMenus } from "../menus-localized"
import type { MenuTextRow } from "../menus-localized"
import type { ResolvedLink, StoredLink } from "../menu-links"

type Location = "main" | "top" | "footer"

const item = (
  id: string,
  kind: StoredLink["kind"],
  target: string | null,
  extra: Partial<StoredLink> = {}
): StoredLink & { menu_id: string } => ({
  id,
  menu_id: id.split(".")[0] ?? "",
  parent_id: null,
  rank: 0,
  label: null,
  kind,
  target,
  url: null,
  ...extra,
})

const menus = [
  { id: "m1", title: "Ana menü", location: "main" as Location, rank: 0 },
  { id: "m2", title: "Kurumsal", location: "footer" as Location, rank: 0 },
]
const links = [
  item("m1.a", "category", "pcat_1", { rank: 0 }),
  item("m1.a1", "product", "prod_1", { parent_id: "m1.a" }),
  item("m1.b", "category", "pcat_2", { rank: 1 }),
  item("m1.c", "system", "blog", { rank: 2 }),
  item("m1.d", "system", "shop", { rank: 3, label: "Mağaza" }),
  item("m1.e", "url", null, { rank: 4, label: "Kampanya", url: "/kampanya" }),
  item("m2.a", "system", "home"),
]
// pcat_2 has no English path: broken in English
const resolved = new Map<string, ResolvedLink>([
  ["m1.a", { name: null, path: "/en/category/knives", broken: false }],
  ["m1.a1", { name: null, path: "/en/product/chef", broken: false }],
  ["m1.b", { name: null, path: null, broken: true }],
  ["m1.c", { name: null, path: null, broken: false }],
  ["m1.d", { name: null, path: null, broken: false }],
  ["m1.e", { name: null, path: "/kampanya", broken: false }],
  ["m2.a", { name: null, path: null, broken: false }],
])
const rows = {
  menus,
  resolved,
  childrenOf: (menuId: string, parentId: string | null) =>
    links.filter((each) => each.menu_id === menuId && each.parent_id === parentId),
}

const row = (menu_id: string, fields: Partial<MenuTextRow>): MenuTextRow => ({
  id: `t-${menu_id}`,
  menu_id,
  locale: "en",
  title: null,
  links: {},
  translation_status: "approved",
  updated_by: null,
  ...fields,
})

describe("menus in another language (adr/0089 Ek C5, docs/24 K22)", () => {
  it("without words: only storefront pages left to their own names, no footer column", () => {
    const shown = localizedMenus(rows, new Map())
    expect(shown).toEqual([
      {
        title: "",
        location: "main",
        rank: 0,
        items: [{ label: null, kind: "system", target: "blog", path: null, children: [] }],
      },
    ])
  })

  it("prints the language's words, leaving out a link without them or without a path there", () => {
    const texts = new Map([
      [
        "m1",
        row("m1", {
          links: {
            "category:pcat_1": {
              label: "Knives",
              children: { "product:prod_1": { label: "Chef" } },
            },
            "category:pcat_2": { label: "Forks" },
            "url:/kampanya": { label: "Sale", url: "/en/sale" },
          },
        }),
      ],
      ["m2", row("m2", { title: "Company" })],
    ])
    const shown = localizedMenus(rows, texts)
    expect(shown[0]?.items.map((each) => [each.label, each.path])).toEqual([
      ["Knives", "/en/category/knives"],
      [null, null],
      ["Sale", "/en/sale"],
    ])
    expect(shown[0]?.items[0]?.children).toEqual([
      { label: "Chef", kind: "product", target: "prod_1", path: "/en/product/chef", children: [] },
    ])
    expect(shown[1]).toMatchObject({ title: "Company", location: "footer" })
    const words = JSON.stringify(shown)
    for (const turkish of ["Ana menü", "Kurumsal", "Mağaza", "Kampanya", "/kampanya"]) {
      expect(words).not.toContain(turkish)
    }
  })

  it("serves only an approved row's words", () => {
    const texts = new Map([
      ["m2", row("m2", { title: "Company", translation_status: "pending_review" })],
    ])
    expect(localizedMenus(rows as never, texts).map((menu) => menu.location)).toEqual(["main"])
  })
})
