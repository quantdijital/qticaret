import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { URL_REGISTRY_MODULE } from "../../../modules/url-registry"
import { priceDisplays } from "../../pricing/price-display"
import { catalogItems } from "../feed-catalog"
import { inLocale } from "../feed-catalog-locale"
import type { LocaleSourceRow, LocaleTexts } from "../feed-catalog-locale"

jest.mock("../../seo/payload", () => ({
  shippingFactsOf: jest.fn(() => Promise.resolve(undefined)),
}))
jest.mock("../../catalog/restrictions", () => ({
  markedCategories: jest.fn(() => Promise.resolve(null)),
}))
jest.mock("../../pricing/price-display", () => ({
  priceDisplays: jest.fn((_container: unknown, ids: string[]) =>
    Promise.resolve(
      new Map(ids.map((id) => [id, { current: 129990, regular: 129990, before: null }]))
    )
  ),
}))
// The product's own texts: served (approved, complete) for the products named here
const mockServedExtensions = new Set<string>()
jest.mock("../../translations/store-reads", () => ({
  servedTranslations: jest.fn((_container: unknown, _model: string, rows: { id: string }[]) => {
    return Promise.resolve(
      new Map(
        rows
          .filter((row) => mockServedExtensions.has(row.id))
          .map((row) => [
            row.id,
            { id: `${row.id}_en`, source_id: row.id, summary_doc: null, description_doc: null },
          ])
      )
    )
  }),
}))

const STOREFRONT = "https://magaza.example.com"

const product = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Şef Bıçağı ${id}`,
  handle: `sef-bicagi-${id}`,
  description: "Paslanmaz çelik şef bıçağı.",
  images: [{ url: `https://cdn.example.com/${id}.jpg`, rank: 0 }],
  categories: [{ id: "pcat_knife", mpath: "pcat_kitchen.pcat_knife" }],
  product_extension: { id: `pext_${id}`, summary_doc: null },
  variants: [
    {
      id: `variant_${id}`,
      title: "Varsayılan",
      manage_inventory: false,
      options: [{ value: "Kırmızı", option: { title: "Renk" } }],
    },
  ],
  ...over,
})

const PRODUCTS = [product("a"), product("b"), product("c")]

/** English texts kept in Medusa Translation, by reference and id. */
const CORE: Record<string, Record<string, Record<string, unknown>>> = {
  product: {
    a: { title: "Chef Knife A", description: "Stainless chef knife." },
    // b: no English description, which its Turkish has
    b: { title: "Chef Knife B" },
    c: { title: "Chef Knife C", description: "Stainless chef knife." },
  },
  product_category: { pcat_kitchen: { name: "Kitchen" }, pcat_knife: { name: "Knives" } },
  product_variant: {},
}

const PATHS = [
  { locale: "tr", entity_id: "a", path: "/sef-bicagi-a" },
  { locale: "tr", entity_id: "b", path: "/sef-bicagi-b" },
  { locale: "tr", entity_id: "c", path: "/sef-bicagi-c" },
  { locale: "en", entity_id: "a", path: "/product/chef-knife-a" },
  { locale: "en", entity_id: "b", path: "/product/chef-knife-b" },
  // c: no English slug, so no English page
]

const containerOf = () =>
  ({
    resolve: (key: string) => {
      if (key === ContainerRegistrationKeys.QUERY) {
        return {
          graph: ({ entity }: { entity: string }) =>
            Promise.resolve({
              data:
                entity === "product_category"
                  ? [
                      { id: "pcat_kitchen", name: "Mutfak" },
                      { id: "pcat_knife", name: "Bıçaklar" },
                    ]
                  : PRODUCTS,
            }),
        }
      }
      if (key === URL_REGISTRY_MODULE) {
        return {
          listUrlEntries: (filters: { locale: string; entity_id: string[] }) =>
            Promise.resolve(
              PATHS.filter(
                (entry) =>
                  entry.locale === filters.locale && filters.entity_id.includes(entry.entity_id)
              )
            ),
        }
      }
      if (key === Modules.TRANSLATION) {
        return {
          listTranslations: (filters: {
            reference: string
            reference_id: string[]
            locale_code: string
          }) =>
            Promise.resolve(
              filters.locale_code !== "en"
                ? []
                : filters.reference_id.flatMap((id) => {
                    const translations = CORE[filters.reference]?.[id]
                    return translations ? [{ reference_id: id, translations }] : []
                  })
            ),
        }
      }
      throw new Error(`unexpected ${key}`)
    },
  }) as unknown as MedusaContainer

describe("a feed's products in another language (docs/24 C9)", () => {
  beforeEach(() => {
    mockServedExtensions.clear()
    mockServedExtensions.add("pext_a").add("pext_b").add("pext_c")
  })

  it("lists every Turkish product as before, at its Turkish address", async () => {
    const items = await catalogItems(containerOf(), STOREFRONT)
    expect(items.map((item) => [item.title, item.link, item.categoryPath])).toEqual([
      ["Şef Bıçağı a", `${STOREFRONT}/sef-bicagi-a`, ["Mutfak", "Bıçaklar"]],
      ["Şef Bıçağı b", `${STOREFRONT}/sef-bicagi-b`, ["Mutfak", "Bıçaklar"]],
      ["Şef Bıçağı c", `${STOREFRONT}/sef-bicagi-c`, ["Mutfak", "Bıçaklar"]],
    ])
    expect(items[0]?.description).toBe("Paslanmaz çelik şef bıçağı.")
  })

  it("lists in English only the complete products, at their /en address, in English", async () => {
    const items = await catalogItems(containerOf(), STOREFRONT, "en")
    // b lacks its description in English, c an English address
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      id: "variant_a",
      title: "Chef Knife A",
      description: "Stainless chef knife.",
      link: `${STOREFRONT}/en/product/chef-knife-a`,
      imageLink: "https://cdn.example.com/a.jpg",
      price: 1299.9,
      categoryPath: ["Kitchen", "Knives"],
    })
  })

  it("prices English in its market's currency, Turkish in lira whatever is asked (docs/24 D1-7)", async () => {
    const asked = jest.mocked(priceDisplays)
    asked.mockClear()
    await catalogItems(containerOf(), STOREFRONT)
    await catalogItems(containerOf(), STOREFRONT, "tr", "USD")
    const english = await catalogItems(containerOf(), STOREFRONT, "en", "USD")
    expect(asked.mock.calls.map((call) => call[2])).toEqual(["try", "try", "usd"])
    expect(english[0]?.price).toBe(1299.9)
  })

  it("leaves a product out whose own texts have no served English row", async () => {
    mockServedExtensions.delete("pext_a")
    expect(await catalogItems(containerOf(), STOREFRONT, "en")).toEqual([])
  })

  it("names no category path when one of its categories has no English name", async () => {
    const kitchen = CORE["product_category"]?.["pcat_kitchen"]
    delete CORE["product_category"]?.["pcat_kitchen"]
    try {
      const [item] = await catalogItems(containerOf(), STOREFRONT, "en")
      expect(item?.categoryPath).toEqual([])
    } finally {
      CORE["product_category"] = { ...CORE["product_category"], pcat_kitchen: kitchen ?? {} }
    }
  })
})

describe("inLocale", () => {
  const row: LocaleSourceRow = {
    id: "prod_1",
    title: "Şef Bıçağı",
    description: "Türkçe açıklama",
    product_extension: { id: "pext_1", summary_doc: { type: "doc" } },
    variants: [
      { id: "v1", title: "20 cm", options: [{ value: "20 cm" }] },
      { id: "v2", title: "24 cm", options: [{ value: "24 cm" }] },
    ],
  }
  const texts = (over: Partial<LocaleTexts> = {}): LocaleTexts => ({
    product: { title: "Chef Knife", description: "English text" },
    variants: new Map([
      ["v1", { title: "8 in" }],
      ["v2", { title: "9.5 in" }],
    ]),
    extension: { id: "pext_1_en", summary_doc: null, description_doc: null },
    ...over,
  })

  it("takes the language's texts and drops the Turkish option values", () => {
    expect(inLocale(row, texts())).toEqual({
      ...row,
      title: "Chef Knife",
      description: "English text",
      product_extension: { id: "pext_1", summary_doc: null, description_doc: null },
      variants: [
        { id: "v1", title: "8 in", options: [] },
        { id: "v2", title: "9.5 in", options: [] },
      ],
    })
  })

  it.each([
    ["no English at all", { product: undefined }],
    ["no English title", { product: { description: "English text" } }],
    ["no English description the Turkish has", { product: { title: "Chef Knife" } }],
    ["no served own texts", { extension: undefined }],
    ["a variant without its English title", { variants: new Map([["v1", { title: "8 in" }]]) }],
  ] as const)("is not there with %s", (_case, over) => {
    expect(inLocale(row, texts(over as Partial<LocaleTexts>))).toBeNull()
  })

  it("needs no description where the Turkish has none, nor one variant's title", () => {
    const plain: LocaleSourceRow = {
      id: "prod_2",
      title: "Bıçak",
      description: null,
      variants: [{ id: "v1", title: "Varsayılan" }],
    }
    expect(
      inLocale(plain, { product: { title: "Knife" }, variants: new Map(), extension: undefined })
    ).toMatchObject({ title: "Knife", description: null, variants: [{ id: "v1", title: null }] })
  })
})
