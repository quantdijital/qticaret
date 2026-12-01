import { fakeTrendyolCatalog } from "@qticaret/testing"
import {
  categoryAttributesOf,
  categoryAttributesSchema,
  categoryTreeSchema,
  fetchCategoryAttributes,
  fetchCategoryTree,
  flattenCategoryTree,
} from "../catalog"
import type { TrendyolApi, TrendyolCall } from "../client"
import type { TrendyolCredentials } from "../credentials"

const credentials: TrendyolCredentials = {
  sellerId: "100000",
  apiKey: "unit-key-0000",
  apiSecret: "unit-secret-0000",
  testMode: false,
}

/** An API answering from the fake catalogue, through each call's own schema. */
function apiOver(answer: (path: string) => unknown) {
  const paths: string[] = []
  const request = jest.fn((_credentials: unknown, _group: unknown, call: TrendyolCall<unknown>) => {
    const path = `/${(call.path as string[]).join("/")}`
    paths.push(path)
    return Promise.resolve(call.schema.parse(answer(path)))
  })
  return { api: { request } as unknown as TrendyolApi, paths }
}

describe("Trendyol's category tree", () => {
  it("flattens to rows with full paths, leaves marked, parents first", () => {
    const rows = flattenCategoryTree(categoryTreeSchema.parse(fakeTrendyolCatalog()).categories)
    expect(rows.find((row) => row.remote_id === 100)).toEqual({
      remote_id: 100,
      parent_remote_id: 10,
      name: "Elbise",
      path: "Giyim > Kadın > Elbise",
      leaf: true,
    })
    expect(rows.find((row) => row.remote_id === 10)?.leaf).toBe(false)
    const order = rows.map((row) => row.remote_id)
    expect(order.indexOf(1)).toBeLessThan(order.indexOf(10))
    expect(order.indexOf(10)).toBeLessThan(order.indexOf(100))
  })

  it("keeps a repeated id once and stops at a deep or looping tree", () => {
    const deep = { id: 1, name: "x", subCategories: [] as unknown[] }
    let at = deep
    for (let id = 2; id < 40; id += 1) {
      const child = { id, name: `x${String(id)}`, subCategories: [] as unknown[] }
      at.subCategories.push(child)
      at = child
    }
    const rows = flattenCategoryTree([
      ...categoryTreeSchema.parse({ categories: [deep] }).categories,
      { id: 1, name: "again" },
    ])
    expect(rows.length).toBeLessThan(20)
    expect(rows.filter((row) => row.remote_id === 1)).toHaveLength(1)
  })

  it("reads the tree from the categories path", async () => {
    const catalog = fakeTrendyolCatalog()
    const { api, paths } = apiOver(() => ({ categories: catalog.categories }))
    const rows = await fetchCategoryTree(api, credentials)
    expect(paths).toEqual(["/product/product-categories"])
    expect(rows.filter((row) => row.leaf).map((row) => row.remote_id)).toEqual([100, 101, 110, 200])
  })
})

describe("a category's attributes", () => {
  it("reads values on their own only for a required attribute without a list or free text", async () => {
    const catalog = fakeTrendyolCatalog()
    const { api, paths } = apiOver((path) => {
      if (path.endsWith("/values")) {
        return catalog.values.get(338)
      }
      return { categoryAttributes: catalog.attributes.get(100) }
    })
    const attributes = await fetchCategoryAttributes(api, credentials, 100)
    expect(paths).toEqual([
      "/product/categories/100/attributes",
      "/product/categories/100/attributes/338/values",
    ])
    expect(attributes.map((attribute) => [attribute.id, attribute.values.length])).toEqual([
      [47, 3],
      [338, 3],
      [1192, 2],
      [14, 0],
    ])
    expect(attributes[3]).toMatchObject({ name: "Materyal", required: false, allow_custom: true })
  })

  it("defaults the flags Trendyol leaves out and drops a repeated attribute", () => {
    const body = categoryAttributesSchema.parse({
      categoryAttributes: [
        { attribute: { id: 5, name: "Desen" } },
        { attribute: { id: 5, name: "Desen" }, required: true },
      ],
    })
    expect(categoryAttributesOf(body)).toEqual([
      {
        id: 5,
        name: "Desen",
        required: false,
        allow_custom: false,
        varianter: false,
        slicer: false,
        values: [],
      },
    ])
  })
})
