import { CATALOG_EXTENSION_MODULE } from "../../../modules/catalog-extension"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import { coreWhole, wholeCoreRecordsIn } from "../core-translations"
import { openIn } from "../locale-gate"

type Filter = Record<string, unknown>

const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", text }] })

// p_1: English title, description and option texts, its extension's English approved; p_2: no
// English description; p_3: Medusa's English whole, its extension's still a draft; p_4: no
// extension; p_5: whole but for one option value; p_6: whole but for a variant title (K22)
const PRODUCTS = [
  {
    id: "p_1",
    title: "Şef bıçağı",
    description: "Uzun açıklama",
    product_extension: { id: "x_1", summary_doc: doc("Özet"), description_doc: null },
    variants: [{ id: "var_1", title: "20 cm" }],
    options: [
      {
        id: "o_1",
        title: "Boy",
        values: [
          { id: "v_1", value: "20 cm" },
          { id: "v_2", value: " " },
        ],
      },
    ],
  },
  { id: "p_2", title: "Ekmek bıçağı", description: "Açıklama", product_extension: null },
  {
    id: "p_3",
    title: "Soyma bıçağı",
    description: "",
    product_extension: { id: "x_3", summary_doc: doc("Özet"), description_doc: null },
  },
  { id: "p_4", title: "Satır", description: null, product_extension: null, options: [] },
  {
    id: "p_5",
    title: "Masat",
    description: null,
    product_extension: null,
    options: [{ id: "o_5", title: "Renk", values: [{ id: "v_5", value: "Kırmızı" }] }],
  },
  {
    id: "p_6",
    title: "Bileyici",
    description: null,
    product_extension: null,
    options: [],
    variants: [
      { id: "var_6", title: "Tek boy" },
      { id: "var_7", title: null },
    ],
  },
]
const TRANSLATIONS = [
  {
    reference: "product",
    reference_id: "p_1",
    translations: { title: "Chef's knife", description: "Long text" },
  },
  { reference: "product", reference_id: "p_2", translations: { title: "Bread knife" } },
  { reference: "product", reference_id: "p_3", translations: { title: "Paring knife" } },
  { reference: "product", reference_id: "p_4", translations: { title: "Cleaver" } },
  { reference: "product", reference_id: "p_5", translations: { title: "Honing steel" } },
  { reference: "product_option", reference_id: "o_1", translations: { title: "Length" } },
  { reference: "product_option_value", reference_id: "v_1", translations: { value: "20 cm" } },
  { reference: "product_option", reference_id: "o_5", translations: { title: "Colour" } },
  { reference: "product_option_value", reference_id: "v_5", translations: { value: "" } },
  { reference: "product_variant", reference_id: "var_1", translations: { title: "20 cm" } },
  { reference: "product", reference_id: "p_6", translations: { title: "Sharpener" } },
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
      listTranslations: (filter: Filter) => {
        reads.push([filter["reference"] as string, filter["reference_id"] as string[]])
        return Promise.resolve(
          TRANSLATIONS.filter(
            (row) =>
              row.reference === filter["reference"] &&
              (filter["reference_id"] as string[]).includes(row.reference_id)
          )
        )
      },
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

const IDS = ["p_1", "p_2", "p_3", "p_4", "p_5", "p_6"]
let reads: [string, string[]][] = []
beforeEach(() => {
  reads = []
})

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
    // p_2 lacks its description, p_3's extension row is a draft; p_4 has nothing more to ask;
    // p_5's option value "Kırmızı" has no English, nor p_6's variant title "Tek boy"
    expect([...whole].sort()).toEqual(["p_1", "p_4"])
  })

  it("asks the variant titles the Turkish record fills (K22)", async () => {
    await wholeCoreRecordsIn(container(), "product", IDS, "en")
    // var_7 has no title in Turkish: nothing to translate, not read; var_1 is
    // p_1's lone variant, never picked by name, so its title doesn't count
    expect(reads).toEqual(expect.arrayContaining([["product_variant", ["var_6"]]]))
  })

  it("asks only the option titles and values the Turkish record fills (K22)", async () => {
    await wholeCoreRecordsIn(container(), "product", IDS, "en")
    // v_2 is blank in Turkish: nothing to translate, not read
    expect(reads).toEqual(
      expect.arrayContaining([
        ["product_option", ["o_1", "o_5"]],
        ["product_option_value", ["v_1", "v_5"]],
      ])
    )
    expect(reads.flatMap(([, ids]) => ids)).not.toContain("v_2")
  })

  it("lists every record in Turkish and none of a closed language", async () => {
    await expect(openIn(container(), "product", IDS, "tr")).resolves.toEqual(IDS)
    await expect(openIn(container([]), "product", IDS, "en")).resolves.toEqual([])
    await expect(openIn(container(), "brand", ["b_1"], "en", { en: [] })).resolves.toEqual([])
    await expect(openIn(container(), "product", IDS, "en")).resolves.toEqual(["p_1", "p_4"])
  })
})
