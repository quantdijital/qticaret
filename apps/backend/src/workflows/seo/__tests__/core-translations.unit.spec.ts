import { CATALOG_EXTENSION_MODULE } from "../../../modules/catalog-extension"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import { coreWhole, wholeCoreRecordsIn } from "../core-translations"
import { openIn } from "../locale-gate"

type Filter = Record<string, unknown>

const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", text }] })

// p_1: English title and description, its extension's English approved; p_2: no English
// description; p_3: Medusa's English whole, its extension's still a draft; p_4: no extension
const PRODUCTS = [
  {
    id: "p_1",
    title: "Şef bıçağı",
    description: "Uzun açıklama",
    product_extension: { id: "x_1", summary_doc: doc("Özet"), description_doc: null },
  },
  { id: "p_2", title: "Ekmek bıçağı", description: "Açıklama", product_extension: null },
  {
    id: "p_3",
    title: "Soyma bıçağı",
    description: "",
    product_extension: { id: "x_3", summary_doc: doc("Özet"), description_doc: null },
  },
  { id: "p_4", title: "Satır", description: null, product_extension: null },
]
const TRANSLATIONS = [
  { reference_id: "p_1", translations: { title: "Chef's knife", description: "Long text" } },
  { reference_id: "p_2", translations: { title: "Bread knife" } },
  { reference_id: "p_3", translations: { title: "Paring knife" } },
  { reference_id: "p_4", translations: { title: "Cleaver" } },
]
const EXTENSION_ROWS = [
  {
    id: "xe_1",
    source_id: "x_1",
    locale: "en",
    translation_status: "approved",
    summary_doc: doc("Summary"),
  },
  {
    id: "xe_3",
    source_id: "x_3",
    locale: "en",
    translation_status: "draft",
    summary_doc: doc("Summary"),
  },
]

const matches = (filter: Filter, row: Record<string, unknown>) =>
  Object.entries(filter).every(([key, value]) =>
    (Array.isArray(value) ? value : [value]).includes(row[key])
  )

function container(enabled: string[] = ["en"]) {
  const services: Record<string, unknown> = {
    query: {
      graph: ({ filters }: { filters: { id: string[] } }) =>
        Promise.resolve({ data: PRODUCTS.filter((row) => filters.id.includes(row.id)) }),
    },
    translation: {
      listTranslations: (filter: Filter) =>
        Promise.resolve(
          TRANSLATIONS.filter((row) =>
            (filter["reference_id"] as string[]).includes(row.reference_id)
          )
        ),
    },
    [CATALOG_EXTENSION_MODULE]: {
      listProductExtensions: (filter: Filter) =>
        Promise.resolve(EXTENSION_ROWS.filter((row) => matches(filter, row))),
    },
    [PLATFORM_SETTINGS_MODULE]: {
      getSection: () => Promise.resolve({ storefront_locales: enabled }),
    },
  }
  return { resolve: (key: string) => services[key] as never }
}

const IDS = ["p_1", "p_2", "p_3", "p_4"]

describe("Medusa's records through the index gate (docs/24 C8)", () => {
  it("needs each field the Turkish record fills, and only those", () => {
    expect(
      coreWhole(["title", "description"], { title: "A", description: "" }, { title: "B" })
    ).toBe(true)
    expect(
      coreWhole(["title", "description"], { title: "A", description: "D" }, { title: "B" })
    ).toBe(false)
    expect(coreWhole(["title"], { title: "A" }, undefined)).toBe(false)
    expect(coreWhole(["title"], { title: "A" }, { title: "  " })).toBe(false)
  })

  it("opens a product whose Medusa translation and extension row are whole and approved", async () => {
    const whole = await wholeCoreRecordsIn(container(), "product", IDS, "en")
    // p_2 lacks its description, p_3's extension row is a draft; p_4 has nothing more to ask
    expect([...whole].sort()).toEqual(["p_1", "p_4"])
  })

  it("lists every record in Turkish and none of a closed language", async () => {
    await expect(openIn(container(), "product", IDS, "tr")).resolves.toEqual(IDS)
    await expect(openIn(container([]), "product", IDS, "en")).resolves.toEqual([])
    await expect(openIn(container(), "brand", ["b_1"], "en", { en: [] })).resolves.toEqual([])
    await expect(openIn(container(), "product", IDS, "en")).resolves.toEqual(["p_1", "p_4"])
  })
})
