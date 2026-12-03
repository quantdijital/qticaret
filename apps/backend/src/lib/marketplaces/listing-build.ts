import type { MarketplaceIssue } from "./issues"
import type { ListingPayload } from "./listing"
import { contentHash } from "./listing"
import type { AttributeBinding, AttributeMap, BindingField } from "./mapping"
import type { RemoteAttribute, RemoteId } from "./types"

/**
 * A variant turned into the line a channel is sent (T-P3), or the issues
 * that stop it before any call (docs/entegrasyonlar/entegrator-ozellikleri.md
 * §7 "ön denetim"): a missing barcode, inventory not tracked, no mapped
 * category, a required attribute without a value, the images, the origin
 * country. Pure: the workflow reads the product, the maps and the cache.
 */

/** What a channel accepts, declared by its adapter (`listingRules`). */
export interface ListingRules {
  minImages: number
  maxImages: number
  titleMax: number
  descriptionMax: number
  /** An image larger than this is refused; checked where the media library knows its size. */
  maxImageBytes: number | null
  /** Its shorter side at least this, where known. */
  minImageSide: number | null
  /** From this moment the origin country is required (Trendyol 2026-12-16); a warning before. */
  originCountryRequiredFrom: Date | null
  brandRequired: boolean
  cargoCompanyRequired: boolean
}

export interface ImageSnapshot {
  /** The file's id where the media library has one, else the image's: the hash's input. */
  id: string
  url: string
  width: number | null
  height: number | null
  bytes: number | null
}

export interface VariantSnapshot {
  id: string
  sku: string | null
  /** The barcode, else the EAN, else the UPC. */
  barcode: string | null
  manageInventory: boolean
  /** Option title → value (`Beden` → `M`). */
  options: Record<string, string>
  /** Kuruş; null without a lira price. */
  tryPrice: number | null
}

export interface ProductSnapshot {
  id: string
  title: string
  description: string
  brand: { id: string; name: string } | null
  fields: Partial<Record<BindingField, string | null>>
  categoryIds: string[]
  primaryCategoryId: string | null
  images: ImageSnapshot[]
  /** Attribute key → its values as text. */
  attributes: Record<string, string[]>
  /** Desi from the product's measures, else the shop's default parcel. */
  desi: number
  /** False for a draft, proposed or rejected product: only a published one is sent. */
  published?: boolean
  /** The product's own KDV rate (`productVatRate`); absent or null, the channel's `vat_rate`. */
  vatRate?: number | null
  variants: VariantSnapshot[]
}

export interface BuildContext {
  rules: ListingRules
  maps: ReadonlyMap<string, { remote_category_id: RemoteId; attribute_map: AttributeMap }>
  attributes: ReadonlyMap<RemoteId, RemoteAttribute[] | null>
  brands: ReadonlyMap<string, { remote_id: RemoteId | null; remote_name: string | null }>
  /** The product's own remote category, over the mapping (§4 `remote_category_override`). */
  override: RemoteId | null
  settings: { vat_rate: number; cargo_company_id: RemoteId | null }
  /** The key the listing was sent under; a different barcode now is `key_changed`. */
  frozenKey: string | null
  /**
   * The group the listing is under on the marketplace: a listing adopted
   * from the seller (adr/0092 Ek 2026-12-03) keeps the seller's own
   * productMainId on an update; a new one is grouped by our product id.
   */
  frozenGroupId?: string | null
  op: "create" | "update"
  now: Date
}

export type BuildResult =
  | { ok: true; payload: ListingPayload; hash: string; warnings: MarketplaceIssue[] }
  | { ok: false; issues: MarketplaceIssue[] }

const problem = (
  code: MarketplaceIssue["code"],
  field: string,
  severity: MarketplaceIssue["severity"] = "error"
): MarketplaceIssue => ({ code, transient: false, text: "", field, severity })

/** The category a product is listed under: its override, its primary category's map, else its first mapped one. */
export function categoryOf(
  product: Pick<ProductSnapshot, "categoryIds" | "primaryCategoryId">,
  ctx: Pick<BuildContext, "maps" | "override">
): { remote: RemoteId; map: AttributeMap; categoryId: string | null } | null {
  const primary = product.primaryCategoryId
  const ordered = [
    ...(primary && product.categoryIds.includes(primary) ? [primary] : []),
    ...[...product.categoryIds].sort(),
  ]
  const mapped = ordered.find((id) => ctx.maps.has(id))
  const map = mapped ? ctx.maps.get(mapped) : undefined
  if (ctx.override) {
    // An override keeps the mapped category's bindings when they are for the same leaf
    const same = map?.remote_category_id === ctx.override
    return { remote: ctx.override, map: map && same ? map.attribute_map : {}, categoryId: null }
  }
  return map && mapped
    ? { remote: map.remote_category_id, map: map.attribute_map, categoryId: mapped }
    : null
}

function sourceValue(
  binding: AttributeBinding,
  product: ProductSnapshot,
  variant: VariantSnapshot
): string | null {
  switch (binding.kind) {
    case "attribute":
      return product.attributes[binding.attribute_key]?.[0] ?? null
    case "option":
      return variant.options[binding.option_title] ?? null
    case "field":
      return binding.field === "brand"
        ? (product.brand?.name ?? null)
        : (product.fields[binding.field] ?? null)
    case "fixed":
      return null
  }
}

/** One attribute's value: a bound id, a fixed one, or free text where allowed. */
function attributeValue(
  attribute: RemoteAttribute,
  binding: AttributeBinding | undefined,
  product: ProductSnapshot,
  variant: VariantSnapshot
): { id: RemoteId; valueId?: RemoteId; text?: string } | null {
  if (!binding) {
    return null
  }
  if (binding.kind === "fixed") {
    return binding.value_id !== undefined
      ? { id: attribute.id, valueId: binding.value_id }
      : { id: attribute.id, text: binding.custom_value ?? "" }
  }
  const ours = sourceValue(binding, product, variant)
  if (ours === null || ours.trim() === "") {
    return null
  }
  const mapped = binding.values[ours]
  if (mapped !== undefined) {
    return { id: attribute.id, valueId: mapped }
  }
  return attribute.allow_custom ? { id: attribute.id, text: ours.trim() } : null
}

function imageIssues(images: readonly ImageSnapshot[], rules: ListingRules): MarketplaceIssue[] {
  const issues: MarketplaceIssue[] = []
  if (images.length < rules.minImages) {
    issues.push(problem("image_invalid", "images"))
  }
  for (const image of images.slice(0, rules.maxImages)) {
    const tooBig = rules.maxImageBytes !== null && (image.bytes ?? 0) > rules.maxImageBytes
    const side = Math.min(image.width ?? Infinity, image.height ?? Infinity)
    const tooSmall = rules.minImageSide !== null && side < rules.minImageSide
    if (!image.url.startsWith("https://") || tooBig || tooSmall) {
      issues.push(problem("image_invalid", `images.${image.id}`))
    }
  }
  return issues
}

/** The adopted listing's own group on an update; else our product's id. */
const groupOf = (productId: string, ctx: BuildContext): string => {
  const frozen = ctx.op === "update" ? (ctx.frozenGroupId?.trim() ?? "") : ""
  return frozen === "" ? productId : frozen
}

export function buildListing(
  product: ProductSnapshot,
  variant: VariantSnapshot,
  ctx: BuildContext
): BuildResult {
  const issues: MarketplaceIssue[] = []
  const warnings: MarketplaceIssue[] = []
  if (product.published === false) {
    issues.push(problem("product_not_published", "status"))
  }
  const key = variant.barcode?.trim() ?? ""
  if (key === "") {
    issues.push(problem("barcode_missing", "barcode"))
  } else if (ctx.frozenKey !== null && ctx.frozenKey !== key) {
    issues.push(problem("key_changed", "barcode"))
  }
  if (!variant.manageInventory) {
    issues.push(problem("inventory_untracked", "manage_inventory"))
  }
  if (variant.tryPrice === null && ctx.op === "create") {
    issues.push(problem("no_try_price", "prices"))
  }
  const category = categoryOf(product, ctx)
  const attributes: ListingPayload["attributes"] = []
  if (!category) {
    issues.push(problem("mapping_missing", "categories"))
  } else {
    const known = ctx.attributes.get(category.remote)
    if (!known) {
      issues.push(problem("mapping_missing", "categories"))
    }
    for (const attribute of known ?? []) {
      const value = attributeValue(attribute, category.map[attribute.id], product, variant)
      if (value) {
        attributes.push(value)
      } else if (attribute.required) {
        issues.push(problem("missing_attribute", `attributes.${attribute.id}`))
      }
    }
  }
  const brand = product.brand ? ctx.brands.get(product.brand.id) : undefined
  if (ctx.rules.brandRequired && (!product.brand || !brand?.remote_id)) {
    issues.push(problem("brand_unknown", "brand"))
  }
  const origin = product.fields.origin_country?.trim() ?? ""
  if (origin === "" && ctx.rules.originCountryRequiredFrom) {
    const required = ctx.now >= ctx.rules.originCountryRequiredFrom
    ;(required ? issues : warnings).push(
      problem("missing_attribute", "origin_country", required ? "error" : "warning")
    )
  }
  if (ctx.rules.cargoCompanyRequired && !ctx.settings.cargo_company_id) {
    issues.push(problem("missing_attribute", "cargo_company_id"))
  }
  const title = product.title.trim()
  if (title === "" || Array.from(title).length > ctx.rules.titleMax) {
    issues.push(problem("invalid_value", "title"))
  }
  if (Array.from(product.description).length > ctx.rules.descriptionMax) {
    issues.push(problem("invalid_value", "description"))
  }
  issues.push(...imageIssues(product.images, ctx.rules))
  if (issues.length > 0 || !category) {
    return { ok: false, issues }
  }
  const images = product.images.slice(0, ctx.rules.maxImages)
  const sku = variant.sku?.trim() ?? ""
  const content: Omit<ListingPayload, "op" | "images" | "salePrice" | "listPrice" | "quantity"> = {
    key,
    groupId: groupOf(product.id, ctx),
    stockCode: sku === "" ? variant.id : sku,
    title,
    description: product.description,
    brandId: brand?.remote_id ?? null,
    brandName: brand?.remote_name ?? product.brand?.name ?? null,
    categoryId: category.remote,
    attributes,
    vatRate: product.vatRate ?? ctx.settings.vat_rate,
    dimensionalWeight: Math.max(1, Math.ceil(product.desi)),
    originCountry: origin === "" ? null : origin,
    cargoCompanyId: ctx.settings.cargo_company_id,
    currency: "TRY",
  }
  const payload: ListingPayload = {
    ...content,
    op: ctx.op,
    images: images.map((image) => image.url),
    // A new listing waits at zero for the stock job (T-P4); its price is the lira price
    ...(ctx.op === "create" && variant.tryPrice !== null
      ? { salePrice: variant.tryPrice, listPrice: variant.tryPrice, quantity: 0 }
      : {}),
  }
  return {
    ok: true,
    payload,
    hash: contentHash(
      content,
      images.map((image) => image.id)
    ),
    warnings,
  }
}
