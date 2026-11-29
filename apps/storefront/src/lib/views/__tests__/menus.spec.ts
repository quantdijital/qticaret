import type { StoreMenu, StoreMenuLink } from "@qticaret/types"
import { describe, expect, it } from "vitest"
import { t, wordsIn } from "@/lib/i18n"
import { footerMenus, mainMenu, menuLink, topLinks } from "../menus"

const link = (more: Partial<StoreMenuLink>): StoreMenuLink => ({
  label: null,
  kind: "url",
  target: null,
  path: null,
  children: [],
  ...more,
})

const menu = (location: StoreMenu["location"], items: StoreMenuLink[], more = {}): StoreMenu => ({
  title: "Menü",
  location,
  rank: 0,
  items,
  ...more,
})

describe("menu links", () => {
  it("places a record by its path, a storefront page and a legal text by the storefront's own", () => {
    expect(menuLink(link({ kind: "category", label: "Çakılar", path: "/cakilar" }), t)).toEqual({
      label: "Çakılar",
      path: "/cakilar",
    })
    expect(menuLink(link({ kind: "system", target: "cart" }), t)).toEqual({
      label: "Sepetim",
      path: "/sepet",
    })
    expect(
      menuLink(link({ kind: "legal", target: "return_policy", label: "İade politikası" }), t)
    ).toEqual({ label: "İade politikası", path: "/yasal/iade-politikasi" })
  })

  it("links the category index, the brand index and the sale page by name (docs/20)", () => {
    expect(
      ["categories", "brands", "sale"].map((target) =>
        menuLink(link({ kind: "system", target }), t)
      )
    ).toEqual([
      { label: "Kategoriler", path: "/kategoriler" },
      { label: "Markalar", path: "/markalar" },
      { label: "Kampanyalar", path: "/kampanyalar" },
    ])
  })

  it("drops a link without a name or an address", () => {
    expect(menuLink(link({ kind: "system", target: "nowhere" }), t)).toBeNull()
    expect(menuLink(link({ kind: "legal", target: "unknown", label: "X" }), t)).toBeNull()
    expect(menuLink(link({ kind: "category", label: null, path: "/a" }), t)).toBeNull()
  })

  it("prints only a path of its own or a secure address, whatever the backend sent", () => {
    const at = (path: string) => menuLink(link({ label: "Bağlantı", path }), t)?.path ?? null
    expect(at("/magaza")).toBe("/magaza")
    expect(at("https://ornek.example/sayfa")).toBe("https://ornek.example/sayfa")
    for (const bad of [
      "//kotu.example",
      "/\\kotu.example",
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,x",
      "http://ornek.example",
      "https://",
      "https:///kotu",
      "magaza",
      "/ma gaza",
    ]) {
      expect(at(bad)).toBeNull()
    }
  })

  it("builds the header's panels, the top links and the footer's columns in order", () => {
    const menus = [
      menu("footer", [link({ label: "Blog", kind: "system", target: "blog" })], {
        title: "İkinci",
        rank: 1,
      }),
      menu("main", [
        link({
          label: "Çakılar",
          kind: "category",
          path: "/cakilar",
          children: [link({ kind: "system", target: "shop" })],
        }),
      ]),
      menu("top", [link({ label: "Hakkımızda", kind: "page", path: "/hakkimizda" })]),
      menu("footer", [link({ label: "X", path: "https://x.com/ornek" })], { title: "Birinci" }),
      menu("footer", [link({ kind: "legal", target: "unknown" })], { title: "Boş", rank: 2 }),
    ]

    expect(mainMenu(menus, t)).toEqual([
      { label: "Çakılar", path: "/cakilar", children: [{ label: "Tüm ürünler", path: "/magaza" }] },
    ])
    expect(topLinks(menus, t)).toEqual([{ label: "Hakkımızda", path: "/hakkimizda" }])
    expect(footerMenus(menus, t).map((group) => group.title)).toEqual(["Birinci", "İkinci"])
    // No header menu: the category tree shows
    expect(mainMenu([], t)).toBeNull()
  })

  it("gives a child its own links for the wide panel: its menu children, else its subcategories", () => {
    const menus = [
      menu("main", [
        link({
          label: "Yurt içi",
          kind: "category",
          target: "pcat_ic",
          path: "/yurt-ici",
          children: [
            link({
              label: "Ege",
              kind: "category",
              target: "pcat_ege",
              path: "/ege",
              children: [link({ label: "Efes", kind: "page", path: "/efes" })],
            }),
            link({ label: "Kapadokya", kind: "category", target: "pcat_kap", path: "/kapadokya" }),
            link({ label: "Rehber", kind: "page", path: "/rehber" }),
          ],
        }),
      ]),
    ]
    const subcategories = (id: string) =>
      id === "pcat_kap" ? [{ label: "Balon turları", path: "/balon" }] : []

    expect(mainMenu(menus, t, new Map(), subcategories)?.[0]?.children).toEqual([
      { label: "Ege", path: "/ege", links: [{ label: "Efes", path: "/efes" }] },
      {
        label: "Kapadokya",
        path: "/kapadokya",
        links: [{ label: "Balon turları", path: "/balon" }],
      },
      { label: "Rehber", path: "/rehber" },
    ])
  })
})

describe("menus in English (adr/0089 Ek C5, docs/24 K22)", () => {
  const en = wordsIn("en")
  // The backend's English answer: the shop's English words, English paths, no Turkish name
  const english = [
    menu(
      "main",
      [
        link({ kind: "category", target: "pcat_1", label: "Knives", path: "/en/category/knives" }),
        link({ kind: "system", target: "order_lookup" }),
        link({ kind: "legal", target: "return_policy", label: "Returns" }),
      ],
      { title: "" }
    ),
    menu("footer", [link({ kind: "system", target: "cart" })], { title: "Company" }),
  ]

  it("prints storefront pages and legal texts under English addresses and words, no Turkish", () => {
    const main = mainMenu(english, en) ?? []
    const footer = footerMenus(english, en)
    expect(main.map((item) => [item.label, item.path])).toEqual([
      ["Knives", "/en/category/knives"],
      ["Find my order", expect.stringMatching(/^\/en\//)],
      ["Returns", expect.stringMatching(/^\/en\//)],
    ])
    const printed = JSON.stringify({ main, footer })
    expect(printed).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/)
    for (const turkish of ["Siparişimi", "Sepetim", "/sepet", "/yasal/"]) {
      expect(printed).not.toContain(turkish)
    }
  })
})
