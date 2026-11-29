import type { MedusaContainer } from "@medusajs/framework/types"
import { URL_REGISTRY_MODULE } from "../../../../modules/url-registry"
import { SEO_ENTITIES } from "../../entities"
import { REGISTRY_TYPES, localeSlugsOf, pathsByLocale } from "../records"

interface Entry {
  locale: string
  path: string
  status: "active" | "reserved"
  entity_type: string
  entity_id: string
}

function containerWith(entries: Entry[]) {
  const listUrlEntries = jest.fn((filters: Record<string, unknown>) =>
    Promise.resolve(
      entries.filter((entry) =>
        Object.entries(filters).every(([key, wanted]) => {
          const list = Array.isArray(wanted) ? (wanted as unknown[]) : [wanted]
          return list.includes(entry[key as keyof Entry])
        })
      )
    )
  )
  const container = {
    resolve: (key: string) => (key === URL_REGISTRY_MODULE ? { listUrlEntries } : undefined),
  } as unknown as MedusaContainer
  return { container, listUrlEntries }
}

const owner = { entity_type: "product", entity_id: "prod_1" }
const entry = (locale: string, path: string, status: Entry["status"] = "active"): Entry => ({
  locale,
  path,
  status,
  ...owner,
})

describe("a record's slugs by language (docs/24 §3 C3)", () => {
  it("names a registry type for every page type with SEO fields", () => {
    expect(Object.keys(REGISTRY_TYPES).sort()).toEqual(Object.keys(SEO_ENTITIES).sort())
  })

  it("gives the English slug, its visitor URL and old paths; never the Turkish one", async () => {
    const { container, listUrlEntries } = containerWith([
      entry("tr", "/urun/sef-bicagi"),
      entry("en", "/product/chef-knife"),
      entry("en", "/product/old-knife", "reserved"),
    ])

    expect(await localeSlugsOf(container, owner)).toEqual({
      en: {
        slug: "chef-knife",
        path: "/product/chef-knife",
        url: "/en/product/chef-knife",
        old_paths: ["/product/old-knife"],
      },
    })
    expect(listUrlEntries).toHaveBeenCalledWith(
      expect.objectContaining({ locale: ["en"] }),
      expect.anything()
    )
  })

  it("answers null for a language the record has no URL in (K10)", async () => {
    const { container } = containerWith([entry("tr", "/urun/sef-bicagi")])

    expect(await localeSlugsOf(container, owner)).toEqual({ en: null })
  })

  it("tells which languages each record has a URL in, for hreflang", async () => {
    const other = { entity_type: "product", entity_id: "prod_2" }
    const { container } = containerWith([
      entry("tr", "/urun/sef-bicagi"),
      entry("en", "/product/chef-knife"),
      entry("en", "/product/old", "reserved"),
      { ...entry("tr", "/urun/tava"), ...other },
    ])

    const found = await pathsByLocale(container, [owner, other])

    expect(found.get("product|prod_1")).toEqual({
      tr: "/urun/sef-bicagi",
      en: "/product/chef-knife",
    })
    expect(found.get("product|prod_2")).toEqual({ tr: "/urun/tava" })
    expect(await pathsByLocale(container, [])).toEqual(new Map())
  })
})
