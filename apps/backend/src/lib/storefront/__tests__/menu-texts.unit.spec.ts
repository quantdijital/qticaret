import {
  keyedLinks,
  linkComplete,
  menuTextsInput,
  missingWords,
  needsLabel,
  needsTitle,
  prunedMenuTexts,
} from "../menu-texts"
import type { TextedLink } from "../menu-texts"

const link = (
  kind: string,
  target: string | null,
  label: string | null = null,
  url: string | null = null,
  children: TextedLink[] = []
): TextedLink => ({ kind, target, label, url, children })

describe("menu link keys (adr/0089 Ek C5)", () => {
  it("keys a link by what it opens, a second one to the same place numbered", () => {
    const keys = keyedLinks([
      link("category", "pcat_1"),
      link("system", "blog"),
      link("url", null, "Kampanya", "/kampanya"),
      link("category", "pcat_1", "Yine"),
    ]).map(([key]) => key)
    expect(keys).toEqual(["category:pcat_1", "system:blog", "url:/kampanya", "category:pcat_1#2"])
  })
})

describe("what a link needs in another language", () => {
  it("needs a label on every link but a storefront page left to its own name", () => {
    expect(needsLabel(link("system", "blog"))).toBe(false)
    expect(needsLabel(link("system", "blog", "Günlük"))).toBe(true)
    // A record's own name is the default language's: never a stand-in (K22)
    expect(needsLabel(link("category", "pcat_1"))).toBe(true)
    expect(needsLabel(link("legal", "kvkk"))).toBe(true)
  })

  it("needs an address on an address link, a title on a footer column", () => {
    const address = link("url", null, "Kampanya", "/kampanya")
    expect(linkComplete(address, { label: "Sale" })).toBe(false)
    expect(linkComplete(address, { label: "Sale", url: "/en/sale" })).toBe(true)
    expect(linkComplete(link("category", "pcat_1"), { label: "  " })).toBe(false)
    expect(needsTitle("footer")).toBe(true)
    expect(needsTitle("main")).toBe(false)
  })

  it("counts the words a menu misses", () => {
    const links = [
      link("category", "pcat_1", null, null, [link("product", "prod_1")]),
      link("system", "blog"),
      link("url", null, "Kampanya", "/kampanya"),
    ]
    expect(missingWords({ location: "footer", links }, null, {})).toBe(5)
    expect(
      missingWords({ location: "footer", links }, "Shop", {
        "category:pcat_1": { label: "Knives", children: { "product:prod_1": { label: "Chef" } } },
        "url:/kampanya": { label: "Sale", url: "/en/sale" },
      })
    ).toBe(0)
  })
})

describe("the words kept on save", () => {
  it("keeps only links the menu has and the words each takes, trimmed, blanks dropped", () => {
    const links = [
      link("category", "pcat_1", null, null, [link("product", "prod_1")]),
      link("url", null, "Kampanya", "/kampanya"),
    ]
    expect(
      prunedMenuTexts(links, {
        "category:pcat_1": {
          label: " Knives ",
          url: "/ignored",
          children: { "product:prod_1": { label: "" }, "product:gone": { label: "Gone" } },
        },
        "url:/kampanya": { label: "Sale", url: "/en/sale" },
        "brand:gone": { label: "Gone" },
      })
    ).toEqual({
      "category:pcat_1": { label: "Knives" },
      "url:/kampanya": { label: "Sale", url: "/en/sale" },
    })
  })

  it("refuses an unsafe address and a dirty or too long label", () => {
    const parse = (links: unknown) => menuTextsInput.safeParse({ title: "Shop", links })
    expect(parse({ "url:/a": { url: "javascript:alert(1)" } }).success).toBe(false)
    expect(parse({ "url:/a": { url: "//evil.example" } }).success).toBe(false)
    expect(parse({ "url:/a": { label: "x".repeat(61) } }).success).toBe(false)
    expect(parse({ "url:/a": { label: "a\u0007b" } }).success).toBe(false)
    expect(parse({ "url:/a": { label: "Sale", url: "https://example.com/sale" } }).success).toBe(
      true
    )
    expect(parse({ "url:/a": { label: "Sale", extra: 1 } }).success).toBe(false)
  })
})
