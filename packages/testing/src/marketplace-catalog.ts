/**
 * A seller's catalogue as the fake marketplaces list it for the product
 * import (adr/0092 Ek 2026-12-03): 34 products, most with variants (size,
 * colour), and the cases the import must survive: an archived one, a
 * rejected one, one waiting approval, one without barcodes (stock codes
 * only), one with neither, a barcode two products share, a picture that
 * is not there, a script in a description, a price that does not read.
 * The same catalogue serves Trendyol and N11 (each in its own fields).
 */

export interface FakeCatalogVariant {
  barcode: string | null
  stockCode: string | null
  color: string | null
  size: string | null
  quantity: number
  /** Lira, as the marketplaces answer. */
  salePrice: number
  listPrice: number
}

export interface FakeCatalogProduct {
  productMainId: string
  title: string
  description: string
  brand: string
  brandId: number
  categoryId: number
  categoryName: string
  vatRate: number
  /** Paths on the fake's own origin (`/images/…`); `missing-…` answers 404. */
  images: string[]
  attributes: { name: string; value: string }[]
  state: "on_sale" | "archived" | "rejected" | "pending"
  variants: FakeCatalogVariant[]
}

const SIZES = ["S", "M", "L"]
const COLORS = ["Siyah", "Lacivert"]

const kinds = [
  { title: "Şef bıçağı", category: 100, name: "Bıçak", brand: "Örnek Marka", brandId: 101 },
  { title: "Pamuk tişört", category: 200, name: "Tişört", brand: "Deneme Marka", brandId: 102 },
  { title: "Kamp çakısı", category: 100, name: "Bıçak", brand: "Örnek Marka", brandId: 101 },
] as const

/** `prefix` keeps two test files' barcodes apart (one database, unique barcodes). */
export function fakeMarketplaceCatalog(prefix = "IMP"): FakeCatalogProduct[] {
  const products: FakeCatalogProduct[] = []
  for (let n = 1; n <= 30; n++) {
    const kind = kinds[n % kinds.length] ?? kinds[0]
    const code = `${prefix}${String(n).padStart(3, "0")}`
    const clothing = kind.category === 200
    const variants: FakeCatalogVariant[] = clothing
      ? COLORS.flatMap((color, c) =>
          SIZES.map((size, s) => ({
            barcode: `${code}${String(c)}${String(s)}`,
            stockCode: `${code}-${color.slice(0, 3).toUpperCase()}-${size}`,
            color,
            size,
            quantity: 5 + s,
            salePrice: 249.9,
            listPrice: 299.9,
          }))
        )
      : n % 2 === 0
        ? SIZES.slice(0, 2).map((size, s) => ({
            barcode: `${code}0${String(s)}`,
            stockCode: `${code}-${size}`,
            color: null,
            size,
            quantity: 10,
            salePrice: 1299.5,
            listPrice: 1499,
          }))
        : [
            {
              barcode: `${code}00`,
              stockCode: code,
              color: null,
              size: null,
              quantity: 3,
              salePrice: 899,
              listPrice: 899,
            },
          ]
    products.push({
      productMainId: `${code}-MAIN`,
      title: `${kind.title} ${String(n)}`,
      description: `<p><strong>${kind.title}</strong> el yapımı.</p><ul><li>Dayanıklı</li></ul>`,
      brand: kind.brand,
      brandId: kind.brandId,
      categoryId: kind.category,
      categoryName: kind.name,
      vatRate: 20,
      images: [`/images/${code.toLowerCase()}-1.png`, `/images/${code.toLowerCase()}-2.png`],
      attributes: [{ name: "Materyal", value: clothing ? "Pamuk" : "Çelik" }],
      state: n === 4 ? "archived" : n === 5 ? "rejected" : n === 6 ? "pending" : "on_sale",
      variants,
    })
  }
  const one = (
    n: number,
    title: string,
    variant: Partial<FakeCatalogVariant>,
    extra: Partial<FakeCatalogProduct> = {}
  ): FakeCatalogProduct => ({
    productMainId: `${prefix}X${String(n)}-MAIN`,
    title,
    description: "<p>Özel ürün</p>",
    brand: "Örnek Marka",
    brandId: 101,
    categoryId: 100,
    categoryName: "Bıçak",
    vatRate: 20,
    images: [`/images/${prefix.toLowerCase()}x${String(n)}.png`],
    attributes: [],
    state: "on_sale",
    variants: [
      {
        barcode: null,
        stockCode: null,
        color: null,
        size: null,
        quantity: 1,
        salePrice: 100,
        listPrice: 100,
        ...variant,
      },
    ],
    ...extra,
  })
  products.push(
    // Stock code only: meets ours by SKU or is made with it
    one(1, "Barkodsuz bileme taşı", { stockCode: `${prefix}-NOBARCODE` }),
    // Neither code: a conflict the shop resolves
    one(2, "Kodsuz önlük", {}),
    // One barcode, two products: both conflicts
    one(3, "Çift barkod A", { barcode: `${prefix}DUP`, stockCode: `${prefix}-DUP-A` }),
    one(4, "Çift barkod B", { barcode: `${prefix}DUP`, stockCode: `${prefix}-DUP-B` }),
    // A picture that is not there: the product comes, the picture is an issue
    one(
      5,
      "Görseli kayıp kılıf",
      { barcode: `${prefix}NOIMG`, stockCode: `${prefix}-NOIMG` },
      {
        images: [`/images/missing-${prefix.toLowerCase()}.png`],
        description: "<p>Kılıf</p><script>alert(1)</script>",
      }
    ),
    // A price that does not read: the row is skipped and counted
    one(6, "Bozuk fiyatlı ürün", {
      barcode: `${prefix}BAD`,
      stockCode: `${prefix}-BAD`,
      salePrice: -5,
    })
  )
  return products
}

/** Every variant of the catalogue, as `[product, variant]` pairs. */
export const catalogVariants = (products: readonly FakeCatalogProduct[]) =>
  products.flatMap((product) => product.variants.map((variant) => [product, variant] as const))
