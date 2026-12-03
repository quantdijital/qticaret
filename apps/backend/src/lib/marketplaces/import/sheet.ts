import type { SheetProduct, SheetVariant } from "../../catalog-sheet"
import { toSlug } from "../../seo/slug"
import { codeKey } from "./matching"
import type { ImportOptions, ImportWarning, ItemVariant } from "./types"

/**
 * A remote product as the catalog import's sheet product (F3.9), so a new
 * one is made by the import's own plan and workflow: handle, options,
 * variants, prices, stock, KDV. Pure; the workflow adds what it looked up
 * (brand, category, a free handle) and checks again as it writes.
 */

/** The longest title kept (the panel's own limit is wider; a marketplace's is 100–200). */
export const TITLE_MAX = 255
const CODE_MAX = 100
const OPTION_MAX = 120
/** When the marketplace's axis values do not tell the variants apart. */
export const FALLBACK_OPTION = "Seçenek"

/**
 * Our price in kuruş for a variant, by the run's rule; null leaves it
 * without one. A marketplace price of 0 is none (review O1): the product
 * stays a draft without a price (`price_missing`), never a 0 ₺ product.
 */
export function ourPrice(
  sale: number | null,
  options: Pick<ImportOptions, "price_rule" | "percent">
): number | null {
  if (sale === null || sale <= 0 || options.price_rule === "none") {
    return null
  }
  if (options.price_rule === "same") {
    return sale
  }
  const priced = Math.round(sale * (1 + (options.percent ?? 0) / 100))
  return priced > 0 ? priced : null
}

const capped = (value: string, max: number) => Array.from(value.trim()).slice(0, max).join("")

/**
 * The variants' option names and each one's values: the marketplace's axes
 * when every variant has them all and no two share them; else one
 * "Seçenek" axis named by each variant's code.
 */
export function optionsOf(variants: readonly ItemVariant[]): {
  names: string[]
  values: string[][]
  fallback: boolean
} {
  if (variants.length <= 1) {
    return { names: [], values: variants.map(() => []), fallback: false }
  }
  const names = [...new Set(variants.flatMap((each) => Object.keys(each.options)))]
    .map((name) => capped(name, OPTION_MAX))
    .filter((name) => name !== "")
    .slice(0, 3)
  const values = variants.map((each) =>
    names.map((name) => capped(each.options[name] ?? "", OPTION_MAX))
  )
  const complete = names.length > 0 && values.every((row) => row.every((value) => value !== ""))
  const keys = values.map((row) => row.map((value) => value.toLocaleLowerCase("tr")).join("\u0000"))
  if (complete && new Set(keys).size === keys.length) {
    return { names, values, fallback: false }
  }
  return {
    names: [FALLBACK_OPTION],
    values: variants.map((each, index) => [
      capped(each.barcode ?? each.stock_code ?? String(index + 1), OPTION_MAX),
    ]),
    fallback: true,
  }
}

export interface SheetInput {
  title: string
  description: string | null
  variants: ItemVariant[]
  options: ImportOptions
  handle: string
  brandHandle: string | null
  categoryHandle: string | null
  /** The KDV cell (`vatRateOf` read it already), or none. */
  vat: string | null
  /** A code that met ours (`match`) is not written again on the new product (review D1). */
  dropMatchedCodes: boolean
}

/** The sheet product, and what it could not keep. */
export function sheetOf(input: SheetInput): { sheet: SheetProduct; warnings: ImportWarning[] } {
  const warnings = new Set<ImportWarning>()
  const { names, values } = optionsOf(input.variants)
  const skus = new Set<string>()
  const barcodes = new Set<string>()
  const variants: SheetVariant[] = input.variants.map((variant, index) => {
    const drop = input.dropMatchedCodes && variant.match !== null
    if (drop) {
      warnings.add("codes_dropped")
    }
    const sku = drop
      ? null
      : codeKey(variant.stock_code) && capped(variant.stock_code ?? "", CODE_MAX)
    const barcode = drop
      ? null
      : codeKey(variant.barcode) && capped(variant.barcode ?? "", CODE_MAX)
    // A code two variants of one product share is kept on the first
    const skuKept = sku && !skus.has(sku.toLowerCase()) ? sku : undefined
    const barcodeKept = barcode && !barcodes.has(barcode) ? barcode : undefined
    if (skuKept) skus.add(skuKept.toLowerCase())
    if (barcodeKept) barcodes.add(barcodeKept)
    const price = ourPrice(variant.sale_price, input.options)
    if (price === null && input.options.price_rule !== "none") {
      warnings.add("price_missing")
    }
    const row = values[index] ?? []
    return {
      line: index + 1,
      options: names.map((name, at): [string, string] => [name, row[at] ?? ""]),
      ...(skuKept ? { sku: skuKept } : {}),
      ...(barcodeKept ? { barcode: barcodeKept } : {}),
      // Lira at the catalog's edge: the import's prices are Medusa's major unit
      ...(price === null ? {} : { price: price / 100 }),
      ...(input.options.import_stock ? { stock: variant.quantity } : {}),
    }
  })
  if (!input.options.import_stock) {
    warnings.add("stock_skipped")
  }
  // No price, or the shop asked for none: never published without one
  const publish =
    input.options.publish &&
    input.options.price_rule !== "none" &&
    variants.every((each) => each.price !== undefined)
  return {
    sheet: {
      handle: input.handle,
      isDerived: true,
      line: 1,
      fields: {
        title: capped(input.title, TITLE_MAX),
        status: publish ? "published" : "draft",
        ...(input.description ? { description: input.description } : {}),
        ...(input.brandHandle ? { brand: input.brandHandle } : {}),
        ...(input.categoryHandle ? { categories: [input.categoryHandle] } : {}),
        ...(input.vat ? { vat: input.vat } : {}),
      },
      attributes: {},
      variants,
    },
    warnings: [...warnings],
  }
}

/** Handles to try in turn: the title's, then with the group key, then numbered. */
export function handleCandidates(title: string, groupKey: string): string[] {
  const base = toSlug(title) || "urun"
  const keyed = toSlug(`${base}-${groupKey}`) || `${base}-urun`
  return [base, keyed, ...[2, 3, 4, 5].map((n) => `${keyed}-${String(n)}`)]
}
