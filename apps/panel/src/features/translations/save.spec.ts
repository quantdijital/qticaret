import { beforeEach, describe, expect, it, vi } from "vitest"
import { changed, fieldKey, writeTranslation } from "./save"
import { TRANSLATION_SCREENS } from "./screens"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

describe("writeTranslation", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({})
  })

  const product = TRANSLATION_SCREENS.product

  it("merges a product's title over Medusa's row and writes its own texts with ?locale=en", async () => {
    await writeTranslation({
      type: "product",
      id: "prod_1",
      locale: "en",
      parts: product.parts,
      stored: [
        { kind: "core", id: "tr_1", values: { title: "Knife", subtitle: "Forged" } },
        { kind: "row", exists: false, values: {}, status: null },
      ],
      draft: {
        [fieldKey(0, "title")]: "Chef's knife",
        [fieldKey(1, "description_doc")]: doc("Handmade."),
      },
      status: "approved",
      seo: {},
      slug: null,
    })
    expect(fetchMock).toHaveBeenCalledWith("/admin/translations/batch", {
      method: "POST",
      body: {
        update: [
          {
            id: "tr_1",
            // Kept fields stay; the description is the document's plain text
            translations: { title: "Chef's knife", subtitle: "Forged", description: "Handmade." },
          },
        ],
      },
    })
    expect(fetchMock).toHaveBeenCalledWith("/admin/products/prod_1/catalog", {
      method: "POST",
      query: { locale: "en" },
      body: { description_doc: doc("Handmade."), translation_status: "approved" },
    })
  })

  it("creates Medusa's row when there is none, and writes nothing unchanged", async () => {
    await writeTranslation({
      type: "category",
      id: "pcat_1",
      locale: "en",
      parts: TRANSLATION_SCREENS.category.parts,
      stored: [{ kind: "core", id: null, values: {} }],
      draft: { [fieldKey(0, "name")]: "Knives" },
      status: "approved",
      seo: { seo_title: "Knives" },
      slug: "knives",
    })
    expect(fetchMock.mock.calls).toEqual([
      [
        "/admin/translations/batch",
        {
          method: "POST",
          body: {
            create: [
              {
                reference: "product_category",
                reference_id: "pcat_1",
                locale_code: "en",
                translations: { name: "Knives" },
              },
            ],
          },
        },
      ],
      [
        "/admin/seo/category/pcat_1",
        { method: "PUT", query: { locale: "en" }, body: { seo_title: "Knives" } },
      ],
      ["/admin/seo/category/pcat_1/slugs/en", { method: "PUT", body: { slug: "knives" } }],
    ])
  })
})

describe("changed", () => {
  it("compares documents by their content and text by its value", () => {
    expect(changed(doc("a"), doc("a"))).toBe(false)
    expect(changed(doc("a"), doc("b"))).toBe(true)
    expect(changed(null, doc(""))).toBe(false)
    expect(changed(null, "")).toBe(false)
    expect(changed("a", "b")).toBe(true)
  })
})
