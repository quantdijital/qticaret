import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { withMessageLocale } from "../../../lib/messaging/locale"
import { URL_REGISTRY_MODULE } from "../../../modules/url-registry"
import { categoryLinks, productCards } from "../cards"

jest.mock("../../pricing/price-display", () => ({
  priceDisplays: jest.fn(() => Promise.resolve(new Map())),
}))
jest.mock("../../seo/facts", () => ({
  PRODUCT_FACT_FIELDS: [],
  productFacts: (row: { title: string }) => ({
    name: row.title,
    images: [],
    variants: [{ price: 1250, strikethrough: null }],
  }),
}))
// a: whole in English; b: no English
jest.mock("../../marketing/feed-catalog-locale", () => ({
  rowsInLocale: jest.fn((_c: unknown, rows: { id: string }[]) =>
    Promise.resolve(
      rows.flatMap((row) => (row.id === "prod_a" ? [{ ...row, title: "Hunting knife" }] : []))
    )
  ),
  categoryNamesIn: jest.fn(() => Promise.resolve(new Map([["pcat_a", "Knives"]]))),
}))

const PATHS: Record<string, Record<string, string>> = {
  tr: { prod_a: "/av-bicagi", prod_b: "/cakmak", pcat_a: "/bicaklar", pcat_b: "/kamp" },
  // prod_b has an English slug but no English texts: its Turkish pair stays
  en: { prod_a: "/hunting-knife", prod_b: "/lighter", pcat_a: "/knives" },
}

const container = {
  resolve: (key: string) => {
    if (key === ContainerRegistrationKeys.QUERY) {
      return {
        graph: ({ entity }: { entity: string }) =>
          Promise.resolve({
            data:
              entity === "product"
                ? [
                    { id: "prod_a", title: "Av bıçağı", variants: [] },
                    { id: "prod_b", title: "Çakmak", variants: [] },
                  ]
                : [
                    { id: "pcat_a", name: "Bıçaklar" },
                    { id: "pcat_b", name: "Kamp" },
                  ],
          }),
      }
    }
    if (key === URL_REGISTRY_MODULE) {
      return {
        listUrlEntries: (filters: { locale: string; entity_id: string[] }) =>
          Promise.resolve(
            filters.entity_id.flatMap((id) => {
              const path = PATHS[filters.locale]?.[id]
              return path ? [{ entity_id: id, path }] : []
            })
          ),
      }
    }
    throw new Error(`unexpected ${key}`)
  },
} as unknown as MedusaContainer

const link = (href: string) => `https://magaza.example${href}`

describe("a campaign's cards in the recipient's language (docs/27 M3)", () => {
  it("gives a product whole in English its English name and /en path", async () => {
    const cards = await withMessageLocale("en", () =>
      productCards(container, ["prod_a", "prod_b"], link)
    )
    expect(cards.get("prod_a")).toMatchObject({
      title: "Hunting knife",
      url: "https://magaza.example/en/hunting-knife",
    })
    // No English texts: the Turkish name and the Turkish path together
    expect(cards.get("prod_b")).toMatchObject({
      title: "Çakmak",
      url: "https://magaza.example/cakmak",
    })
    // The campaign's currency, whatever the recipient's market
    expect(cards.get("prod_a")?.price).toMatch(/₺/)
  })

  it("leaves a Turkish message as it was", async () => {
    const cards = await productCards(container, ["prod_a"], link)
    expect(cards.get("prod_a")).toMatchObject({
      title: "Av bıçağı",
      url: "https://magaza.example/av-bicagi",
    })
  })

  it("names a category in English only with its English address", async () => {
    const links = await withMessageLocale("en", () =>
      categoryLinks(container, ["pcat_a", "pcat_b"], link)
    )
    expect(links.get("pcat_a")).toEqual({
      title: "Knives",
      url: "https://magaza.example/en/knives",
    })
    expect(links.get("pcat_b")).toEqual({ title: "Kamp", url: "https://magaza.example/kamp" })
  })
})
