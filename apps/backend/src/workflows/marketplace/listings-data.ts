import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type {
  ImageSnapshot,
  ProductSnapshot,
  VariantSnapshot,
} from "../../lib/marketplaces/listing-build"
import { productVatRate } from "../../lib/marketplaces/listing-settings"
import type { ShopVatRates } from "../../lib/marketplaces/listing-settings"
import { fromMedusaAmount } from "../../lib/money/medusa"
import { shopVatRates } from "./listings-vat"

const NO_VAT_RATES: ShopVatRates = { byType: new Map(), fallback: null }

type Container = Pick<MedusaContainer, "resolve">

/**
 * Our products as a listing reads them (T-P3): the fields the pre-send
 * check and the payload need, from Medusa's product, the brand link, the
 * catalogue extension (primary category), the attribute values and the
 * media library (an image's size, its file's id for the hash).
 */

const FIELDS = [
  "id",
  "title",
  "description",
  "origin_country",
  "material",
  "hs_code",
  "type_id",
  "status",
  "weight",
  "length",
  "width",
  "height",
  "brand.id",
  "brand.name",
  "categories.id",
  "product_extension.primary_category_id",
  "images.id",
  "images.url",
  "images.rank",
  "media_assets.url",
  "media_assets.file_id",
  "media_assets.width",
  "media_assets.height",
  "media_assets.size",
  "attribute_values.value_text",
  "attribute_values.value_number",
  "attribute_values.value_boolean",
  "attribute_values.value_options",
  "attribute_values.definition.key",
  "variants.id",
  "variants.sku",
  "variants.barcode",
  "variants.ean",
  "variants.upc",
  "variants.manage_inventory",
  "variants.options.value",
  "variants.options.option.title",
  "variants.prices.amount",
  "variants.prices.currency_code",
  "variants.prices.price_list_id",
]

type Nullable<T> = T | null | undefined

interface ProductRow {
  id: string
  title: string
  description?: Nullable<string>
  origin_country?: Nullable<string>
  material?: Nullable<string>
  hs_code?: Nullable<string>
  type_id?: Nullable<string>
  status?: Nullable<string>
  weight?: Nullable<number | string>
  length?: Nullable<number | string>
  width?: Nullable<number | string>
  height?: Nullable<number | string>
  brand?: Nullable<{ id: string; name: string }>
  categories?: Nullable<Nullable<{ id: string }>[]>
  product_extension?: Nullable<{ primary_category_id?: Nullable<string> }>
  images?: Nullable<Nullable<{ id: string; url: string; rank?: Nullable<number> }>[]>
  media_assets?: Nullable<
    Nullable<{
      url: string
      file_id?: Nullable<string>
      width?: Nullable<number>
      height?: Nullable<number>
      size?: Nullable<number>
    }>[]
  >
  attribute_values?: Nullable<
    Nullable<{
      value_text?: Nullable<string>
      value_number?: unknown
      value_boolean?: Nullable<boolean>
      value_options?: unknown
      definition?: Nullable<{ key?: Nullable<string> }>
    }>[]
  >
  variants?: Nullable<
    Nullable<{
      id: string
      sku?: Nullable<string>
      barcode?: Nullable<string>
      ean?: Nullable<string>
      upc?: Nullable<string>
      manage_inventory?: Nullable<boolean>
      options?: Nullable<Nullable<{ value: string; option?: Nullable<{ title: string }> }>[]>
      prices?: Nullable<
        Nullable<{ amount: unknown; currency_code: string; price_list_id?: Nullable<string> }>[]
      >
    }>[]
  >
}

const present = <T>(items: Nullable<Nullable<T>[]>): T[] =>
  (items ?? []).filter((item): item is T => item !== null && item !== undefined)

const text = (value: unknown): string | null => {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value !== "string" && typeof value !== "number") {
    return null
  }
  const out = String(value).trim()
  return out === "" ? null : out
}

function attributeTexts(row: ProductRow): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const value of present(row.attribute_values)) {
    const key = value.definition?.key
    if (!key) {
      continue
    }
    const options = Array.isArray(value.value_options) ? value.value_options.map(text) : []
    const values = [
      text(value.value_text),
      text(value.value_number),
      value.value_boolean === null || value.value_boolean === undefined
        ? null
        : String(value.value_boolean),
      ...options,
    ].filter((item): item is string => item !== null)
    out[key] = [...(out[key] ?? []), ...values]
  }
  return out
}

interface PricedRow {
  prices?: Nullable<
    Nullable<{ amount: unknown; currency_code: string; price_list_id?: Nullable<string> }>[]
  >
}

/** The variant's lira price in kuruş, outside any price list; null without one. */
function tryPriceOf(variant: PricedRow): number | null {
  const base = present(variant.prices).find(
    (price) => price.currency_code.toLowerCase() === "try" && !price.price_list_id
  )
  if (!base) {
    return null
  }
  try {
    return fromMedusaAmount(base.amount as string, { allowRounding: true })
  } catch {
    return null
  }
}

/** Desi from the product's measures (cm), else from its weight; the caller's default otherwise. */
function desiOf(row: ProductRow, fallback: number): number {
  const [l, w, h] = [row.length, row.width, row.height].map((v) => Number(v ?? 0))
  if (l && w && h && l > 0 && w > 0 && h > 0) {
    return (l * w * h) / 3000
  }
  return fallback
}

export function snapshotOf(
  row: ProductRow,
  fallbackDesi: number,
  vat: ShopVatRates = NO_VAT_RATES
): ProductSnapshot {
  const media = new Map(present(row.media_assets).map((asset) => [asset.url, asset]))
  const images: ImageSnapshot[] = present(row.images)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    .map((image) => {
      const asset = media.get(image.url)
      return {
        id: asset?.file_id ?? image.id,
        url: image.url,
        width: asset?.width ?? null,
        height: asset?.height ?? null,
        bytes: asset?.size ?? null,
      }
    })
  const variants: VariantSnapshot[] = present(row.variants).map((variant) => ({
    id: variant.id,
    sku: variant.sku ?? null,
    barcode: text(variant.barcode) ?? text(variant.ean) ?? text(variant.upc),
    manageInventory: variant.manage_inventory !== false,
    options: Object.fromEntries(
      present(variant.options).flatMap((option) =>
        option.option?.title ? [[option.option.title, option.value]] : []
      )
    ),
    tryPrice: tryPriceOf(variant),
  }))
  return {
    id: row.id,
    title: row.title,
    published: row.status === "published",
    description: row.description ?? "",
    brand: row.brand ? { id: row.brand.id, name: row.brand.name } : null,
    fields: {
      origin_country: text(row.origin_country),
      material: text(row.material),
      hs_code: text(row.hs_code),
      weight: text(row.weight),
    },
    categoryIds: present(row.categories).map((category) => category.id),
    primaryCategoryId: row.product_extension?.primary_category_id ?? null,
    images,
    attributes: attributeTexts(row),
    desi: desiOf(row, fallbackDesi),
    vatRate: productVatRate(text(row.type_id), vat),
    variants,
  }
}

/** The products by id, as snapshots; a missing id is left out. */
export async function loadSnapshots(
  container: Container,
  productIds: readonly string[],
  fallbackDesi = 1
): Promise<ProductSnapshot[]> {
  if (productIds.length === 0) {
    return []
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: FIELDS,
    filters: { id: [...new Set(productIds)] },
  })
  const vat = await shopVatRates(container)
  return (data as unknown as ProductRow[]).map((row) => snapshotOf(row, fallbackDesi, vat))
}

/** Our variants by barcode, for matching the marketplace's existing listings. */
export async function variantsByBarcode(
  container: Container,
  barcodes: readonly string[]
): Promise<Map<string, { variant_id: string; product_id: string }>> {
  const out = new Map<string, { variant_id: string; product_id: string }>()
  if (barcodes.length === 0) {
    return out
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_variant",
    fields: ["id", "product_id", "barcode", "ean", "upc"],
    filters: { $or: [{ barcode: [...barcodes] }, { ean: [...barcodes] }, { upc: [...barcodes] }] },
  })
  for (const row of data as {
    id: string
    product_id: string
    barcode?: Nullable<string>
    ean?: Nullable<string>
    upc?: Nullable<string>
  }[]) {
    const key = text(row.barcode) ?? text(row.ean) ?? text(row.upc)
    if (key && !out.has(key)) {
      out.set(key, { variant_id: row.id, product_id: row.product_id })
    }
  }
  return out
}
