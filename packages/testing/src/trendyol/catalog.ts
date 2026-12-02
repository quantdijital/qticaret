/**
 * The fake Trendyol's catalogue (docs/entegrasyonlar/pazaryeri.md §11, P2):
 * a small category tree and its leaves' attributes, shaped as Trendyol's
 * category and attribute reads answer. A test may change it in place
 * (`fake.catalog`) to see a category renamed, moved or gone.
 */

export interface FakeTrendyolCategory {
  id: number
  name: string
  parentId: number | null
  subCategories: FakeTrendyolCategory[]
}

export interface FakeTrendyolAttribute {
  attribute: { id: number; name: string }
  required: boolean
  allowCustom: boolean
  varianter: boolean
  slicer: boolean
  /** Left out: read on their own (`.../attributes/:id/values`), as Trendyol's newer reads do. */
  attributeValues?: { id: number; name: string }[]
}

export interface FakeTrendyolCatalog {
  categories: FakeTrendyolCategory[]
  /** A leaf's attributes by its id. */
  attributes: Map<number, FakeTrendyolAttribute[]>
  /** An attribute's values read on their own, by attribute id. */
  values: Map<number, { id: number; name: string }[]>
}

const node = (
  id: number,
  name: string,
  parentId: number | null,
  subCategories: FakeTrendyolCategory[] = []
): FakeTrendyolCategory => ({ id, name, parentId, subCategories })

export const FAKE_COLOR = 47
export const FAKE_SIZE = 338
export const FAKE_ORIGIN = 1192
export const FAKE_MATERIAL = 14

export function fakeTrendyolCatalog(): FakeTrendyolCatalog {
  const color: FakeTrendyolAttribute = {
    attribute: { id: FAKE_COLOR, name: "Renk" },
    required: true,
    allowCustom: false,
    varianter: true,
    slicer: true,
    attributeValues: [
      { id: 1001, name: "Siyah" },
      { id: 1002, name: "Beyaz" },
      { id: 1003, name: "Kırmızı" },
    ],
  }
  const origin: FakeTrendyolAttribute = {
    attribute: { id: FAKE_ORIGIN, name: "Menşei" },
    required: true,
    allowCustom: false,
    varianter: false,
    slicer: false,
    attributeValues: [
      { id: 2001, name: "TR" },
      { id: 2002, name: "CN" },
    ],
  }
  const size: FakeTrendyolAttribute = {
    attribute: { id: FAKE_SIZE, name: "Beden" },
    required: true,
    allowCustom: false,
    varianter: true,
    slicer: false,
  }
  const material: FakeTrendyolAttribute = {
    attribute: { id: FAKE_MATERIAL, name: "Materyal" },
    required: false,
    allowCustom: true,
    varianter: false,
    slicer: false,
    attributeValues: [],
  }
  return {
    categories: [
      node(1, "Giyim", null, [
        node(10, "Kadın", 1, [node(100, "Elbise", 10), node(101, "Bluz", 10)]),
        node(11, "Erkek", 1, [node(110, "Gömlek", 11)]),
      ]),
      node(2, "Ev & Yaşam", null, [node(20, "Mutfak", 2, [node(200, "Mutfak Bıçağı", 20)])]),
    ],
    attributes: new Map([
      [100, [color, size, origin, material]],
      [101, [color, size, origin]],
      [110, [color, size, origin]],
      [200, [color, origin, material]],
    ]),
    values: new Map([
      [
        FAKE_SIZE,
        [
          { id: 3001, name: "S" },
          { id: 3002, name: "M" },
          { id: 3003, name: "L" },
        ],
      ],
    ]),
  }
}

/** The catalogue's answer to a GET under `/integration`, or undefined for another path. */
export function catalogAnswer(catalog: FakeTrendyolCatalog, path: string): unknown {
  if (path === "/integration/product/product-categories") {
    return { categories: catalog.categories }
  }
  const attributes = /^\/integration\/product\/categories\/(\d+)\/attributes$/.exec(path)
  if (attributes) {
    const id = Number(attributes[1])
    const list = catalog.attributes.get(id)
    return list ? { id, categoryAttributes: list } : undefined
  }
  const values = /^\/integration\/product\/categories\/(\d+)\/attributes\/(\d+)\/values$/.exec(path)
  if (values) {
    return catalog.values.get(Number(values[2]))
  }
  return undefined
}
