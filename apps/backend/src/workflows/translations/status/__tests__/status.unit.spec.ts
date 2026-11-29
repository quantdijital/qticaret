import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { BRANDS_MODULE } from "../../../../modules/brands"
import { CATALOG_EXTENSION_MODULE } from "../../../../modules/catalog-extension"
import { isTranslationStatusType } from "../entities"
import { SLUG_FIELD, combineTranslationStatus } from "../measure"
import { corePart, productExtensionsOf, rowPart } from "../parts"

type Row = Record<string, unknown>

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

/** A container whose query answers per entity, and whose modules list rows by filter. */
function containerOf(
  graph: Record<string, Row[]>,
  modules: Record<string, Record<string, (filters: Row) => Row[]>> = {}
) {
  const query = {
    graph: jest.fn(({ entity }: { entity: string }) =>
      Promise.resolve({ data: graph[entity] ?? [] })
    ),
  }
  return {
    query,
    resolve: (key: string) => {
      if (key === ContainerRegistrationKeys.QUERY) {
        return query
      }
      const methods = modules[key] ?? {}
      return Object.fromEntries(
        Object.entries(methods).map(([name, list]) => [
          name,
          (filters: Row) => Promise.resolve(list(filters)),
        ])
      )
    },
  } as never
}

describe("combineTranslationStatus", () => {
  const part = (required: number, missing: string[], complete: boolean) => ({
    required,
    translated: required - missing.length,
    missing,
    complete,
  })

  it("counts the slug as one more required field", () => {
    expect(combineTranslationStatus("p", [part(1, [], true), part(2, [], true)], true)).toEqual({
      id: "p",
      required: 4,
      translated: 4,
      missing: [],
      has_path: true,
      complete: true,
    })
  })

  it("is incomplete without a slug, naming it", () => {
    const status = combineTranslationStatus("p", [part(1, [], true)], false)
    expect(status).toMatchObject({ required: 2, translated: 1, complete: false })
    expect(status.missing).toEqual([SLUG_FIELD])
  })

  it("is incomplete while a part is, though all fields are there (a draft row)", () => {
    expect(combineTranslationStatus("p", [part(1, [], false)], true).complete).toBe(false)
  })

  it("lists every part's missing fields once", () => {
    const status = combineTranslationStatus(
      "p",
      [part(1, ["title"], false), part(2, ["description_doc", "title"], false)],
      true
    )
    expect(status.missing).toEqual(["title", "description_doc"])
    expect(status).toMatchObject({ required: 4, translated: 1 })
  })
})

describe("corePart", () => {
  it("reads Medusa's translation map as approved, required only where the source has it", async () => {
    const container = containerOf({
      product: [
        { id: "a", title: "Şef bıçağı", subtitle: "Dövme" },
        { id: "b", title: "Ekmek bıçağı" },
        { id: "c", title: "" },
      ],
      translation: [{ id: "t1", reference_id: "a", translations: { title: "Chef's knife" } }],
    })
    const measured = await corePart("product", "product")(container, ["a", "b", "c"], "en")
    expect(measured.get("a")).toEqual({ required: 1, translated: 1, missing: [], complete: true })
    expect(measured.get("b")).toEqual({
      required: 1,
      translated: 0,
      missing: ["title"],
      complete: false,
    })
    // Nothing needed: complete with nothing to count
    expect(measured.get("c")).toMatchObject({ required: 0, complete: true })
  })

  it("asks Medusa for the language's rows of this reference only", async () => {
    const container = containerOf({ product_category: [{ id: "k", name: "Bıçaklar" }] })
    await corePart("product_category", "product_category")(container, ["k"], "en")
    const calls = (container as unknown as { query: { graph: jest.Mock<unknown, [unknown]> } })
      .query.graph.mock.calls
    expect(calls[1]?.[0]).toMatchObject({
      entity: "translation",
      filters: { reference: "product_category", reference_id: ["k"], locale_code: "en" },
    })
  })
})

describe("rowPart", () => {
  it("measures our language rows against their source, approved ones only", async () => {
    const sources: Row[] = [
      { id: "b1", name: "Atölye", description_doc: doc("Usta işi") },
      { id: "b2", name: "Demirci", description_doc: null },
    ]
    const rows: Row[] = [
      {
        id: "r1",
        source_id: "b1",
        name: "Workshop",
        description_doc: doc("Handmade"),
        translation_status: "pending_review",
      },
      { id: "r2", source_id: "b2", name: "Smith", translation_status: "approved" },
    ]
    const container = containerOf(
      {},
      {
        [BRANDS_MODULE]: {
          listBrands: (filters) => ("source_id" in filters ? rows : sources),
        },
      }
    )
    const measured = await rowPart("brand")(container, ["b1", "b2", "b3"], "en")
    expect(measured.get("b1")).toMatchObject({ required: 2, translated: 2, complete: false })
    expect(measured.get("b2")).toEqual({ required: 1, translated: 1, missing: [], complete: true })
    // A record with no source row needs nothing there
    expect(measured.get("b3")).toMatchObject({ required: 0, complete: true })
  })

  it("maps a product to its extension row", async () => {
    const container = containerOf(
      {
        product: [
          { id: "p1", product_extension: { id: "x1" } },
          { id: "p2", product_extension: null },
        ],
      },
      {
        [CATALOG_EXTENSION_MODULE]: {
          listProductExtensions: (filters) =>
            "source_id" in filters
              ? []
              : [{ id: "x1", description_doc: doc("Uzun"), summary_doc: null }],
        },
      }
    )
    expect(await productExtensionsOf(container, ["p1", "p2"])).toEqual(new Map([["p1", "x1"]]))
    const measured = await rowPart("product_extension", productExtensionsOf)(
      container,
      ["p1", "p2"],
      "en"
    )
    expect(measured.get("p1")).toMatchObject({ missing: ["description_doc"], complete: false })
    expect(measured.get("p2")).toMatchObject({ required: 0, complete: true })
  })
})

describe("isTranslationStatusType", () => {
  it.each(["product", "category", "collection", "brand", "post", "page", "landing"])(
    "knows %s",
    (type) => {
      expect(isTranslationStatusType(type)).toBe(true)
    }
  )

  it.each(["post_tag", "menu", "", 1])("refuses %s", (type) => {
    expect(isTranslationStatusType(type)).toBe(false)
  })
})
