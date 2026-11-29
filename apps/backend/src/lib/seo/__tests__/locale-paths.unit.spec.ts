import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  BACKEND_ROOT_SEGMENTS,
  LOCALE_PATH_RULES,
  isStorefrontKeptIn,
  landingPathIn,
  recordPathIn,
  slugFromTitle,
  slugOfPath,
  startsInReservedRootIn,
} from "../locale-paths"
import { LOCALE_ROOTS, RESERVED_ROOT_SEGMENTS, isStorefrontKept } from "../paths"

const ROUTE_MAP = join(__dirname, "../../../../../../packages/ui/src/routes.ts")
const PREFIXED = { product: "prefixed", category: "prefixed", brand: "prefixed" } as const
const FLAT = { product: "flat", category: "flat", brand: "flat" } as const
const NESTED = { ...PREFIXED, category: "nested" } as const

describe("record paths in another language (docs/24 §3 C3)", () => {
  it("has the words of every prefixed language", () => {
    expect(Object.keys(LOCALE_PATH_RULES).sort()).toEqual([...LOCALE_ROOTS].sort())
  })

  it("keeps every root an English system page of the route map starts with", () => {
    const source = readFileSync(ROUTE_MAP, "utf8")
    const roots = [...source.matchAll(/\ben: "\/en\/([^"/]+)/g)].map((match) => match[1] ?? "")

    expect(roots.length).toBeGreaterThan(10)
    for (const root of new Set(roots)) {
      expect([root, isStorefrontKeptIn("en", `/${root}`)]).toEqual([root, true])
    }
  })

  it("keeps the backend's own roots in every language, as Turkish does", () => {
    for (const segment of BACKEND_ROOT_SEGMENTS) {
      expect(RESERVED_ROOT_SEGMENTS.has(segment)).toBe(true)
      expect(isStorefrontKeptIn("en", `/${segment}`)).toBe(true)
      expect(isStorefrontKeptIn("en", `/${segment}/x`)).toBe(true)
    }
  })

  it("answers Turkish, and a language with no rules, exactly as before", () => {
    for (const path of ["/sepet", "/sepet/x", "/urun/x", "/cart", "/blog/kategori", "/x"]) {
      expect(isStorefrontKeptIn("tr", path)).toBe(isStorefrontKept(path))
      expect(isStorefrontKeptIn("de", path)).toBe(isStorefrontKept(path))
    }
  })

  it("lets records live under English prefixes, never at the prefix itself", () => {
    expect(isStorefrontKeptIn("en", "/product")).toBe(true)
    expect(isStorefrontKeptIn("en", "/product/chef-knife")).toBe(false)
    expect(isStorefrontKeptIn("en", "/blog/author")).toBe(true)
    expect(isStorefrontKeptIn("en", "/blog/author/jane")).toBe(false)
    expect(isStorefrontKeptIn("en", "/cart/x")).toBe(true)
  })

  it("tells a nested category tree under a kept root", () => {
    expect(startsInReservedRootIn("en", "/product/knives")).toBe(true)
    expect(startsInReservedRootIn("en", "/kitchen/knives")).toBe(false)
    expect(startsInReservedRootIn("tr", "/kitchen/knives")).toBe(false)
  })

  it.each([
    ["product", ["chef-knife"], PREFIXED, "/product/chef-knife"],
    ["product", ["chef-knife"], FLAT, "/chef-knife"],
    ["product_category", ["kitchen", "knives"], PREFIXED, "/category/kitchen/knives"],
    ["product_category", ["kitchen", "knives"], NESTED, "/kitchen/knives"],
    ["product_category", ["knives"], FLAT, "/knives"],
    ["brand", ["acme"], PREFIXED, "/brand/acme"],
    ["brand", ["acme"], FLAT, "/acme"],
    ["product_collection", ["summer"], FLAT, "/collection/summer"],
    ["page", ["about-us"], PREFIXED, "/about-us"],
    ["post", ["knife-care"], FLAT, "/blog/knife-care"],
    ["post_category", ["care"], PREFIXED, "/blog/category/care"],
    ["post_tag", ["steel"], PREFIXED, "/blog/tagged/steel"],
    ["post_author", ["jane"], PREFIXED, "/blog/author/jane"],
  ] as const)("builds a %s path from %j", (type, slugs, styles, expected) => {
    expect(recordPathIn("en", type, slugs, styles)).toBe(expected)
  })

  it("builds nothing for an unknown type, the default language or no slug", () => {
    expect(recordPathIn("en", "customer", ["x"], PREFIXED)).toBeNull()
    expect(recordPathIn("tr", "product", ["x"], PREFIXED)).toBeNull()
    expect(recordPathIn("en", "product", [], PREFIXED)).toBeNull()
  })

  it("puts a landing page under its category's path and reads a slug back", () => {
    expect(landingPathIn("/category/knives", "stainless")).toBe("/category/knives/stainless")
    expect(slugOfPath("/category/kitchen/knives")).toBe("knives")
  })

  it("suggests ASCII slugs from titles in any language", () => {
    expect(slugFromTitle("Chef's Knife 20 cm")).toBe("chef-s-knife-20-cm")
    expect(slugFromTitle("Crème Brûlée Torch")).toBe("creme-brulee-torch")
    expect(slugFromTitle("Şef Bıçağı")).toBe("sef-bicagi")
    expect(slugFromTitle("!!! 2024")).toBe("")
  })
})
