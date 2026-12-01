/**
 * The fake N11's catalogue, shaped as developer.n11.com documents
 * `GET /cdn/categories` (the whole tree, `subCategories: null` on a leaf)
 * and `GET /cdn/category/{id}/attribute` (`categoryAttributes`). The brand
 * is attribute 1 ("Marka"), required, free text, as on N11. A test may
 * change it in place (`fake.catalog`).
 */

export interface FakeN11Category {
  id: number
  name: string
  parentId: number | null
  subCategories: FakeN11Category[] | null
}

export interface FakeN11Attribute {
  attributeId: number
  attributeName: string
  isMandatory: boolean
  isVariant: boolean
  isSlicer: boolean
  isCustomValue: boolean
  isN11Grouping: boolean
  attributeOrder: number
  attributeValues: { id: number; value: string }[]
}

export interface FakeN11Catalog {
  categories: FakeN11Category[]
  /** A leaf's attributes by its id. */
  attributes: Map<number, FakeN11Attribute[]>
}

export const FAKE_N11_BRAND = 1
export const FAKE_N11_COLOR = 2
export const FAKE_N11_SIZE = 3

const node = (
  id: number,
  name: string,
  parentId: number | null,
  children: FakeN11Category[] = []
): FakeN11Category => ({
  id,
  name,
  parentId,
  subCategories: children.length > 0 ? children : null,
})

const attribute = (
  attributeId: number,
  attributeName: string,
  flags: Partial<Omit<FakeN11Attribute, "attributeId" | "attributeName">>
): FakeN11Attribute => ({
  attributeId,
  attributeName,
  isMandatory: false,
  isVariant: false,
  isSlicer: false,
  isCustomValue: false,
  isN11Grouping: false,
  attributeOrder: attributeId,
  attributeValues: [],
  ...flags,
})

export function fakeN11Catalog(): FakeN11Catalog {
  const brand = attribute(FAKE_N11_BRAND, "Marka", { isMandatory: true, isCustomValue: true })
  const color = attribute(FAKE_N11_COLOR, "Renk", {
    isMandatory: true,
    isVariant: true,
    isSlicer: true,
    attributeValues: [
      { id: 5001, value: "Siyah" },
      { id: 5002, value: "Beyaz" },
    ],
  })
  const size = attribute(FAKE_N11_SIZE, "Beden", {
    isVariant: true,
    attributeValues: [
      { id: 6001, value: "S" },
      { id: 6002, value: "M" },
    ],
  })
  return {
    categories: [
      node(1000, "Moda", null, [
        node(1001, "Kadın Giyim", 1000, [node(1002, "Elbise", 1001)]),
        node(1003, "Erkek Giyim", 1000, [node(1004, "Gömlek", 1003)]),
      ]),
      node(2000, "Ev & Yaşam", null, [node(2001, "Mutfak Bıçağı", 2000)]),
    ],
    attributes: new Map([
      [1002, [brand, color, size]],
      [1004, [brand, color, size]],
      [2001, [brand, color]],
    ]),
  }
}

/** The catalogue's answer to a GET, or undefined for another path. */
export function n11CatalogAnswer(catalog: FakeN11Catalog, path: string): unknown {
  if (path === "/cdn/categories") {
    return catalog.categories
  }
  const attributes = /^\/cdn\/category\/(\d+)\/attribute$/.exec(path)
  if (attributes) {
    const id = Number(attributes[1])
    const list = catalog.attributes.get(id)
    return list ? { id, name: `Kategori ${String(id)}`, categoryAttributes: list } : undefined
  }
  return undefined
}
