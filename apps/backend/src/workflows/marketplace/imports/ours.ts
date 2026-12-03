import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { codeKey, codeSpellings } from "../../../lib/marketplaces/import/matching"
import type { OurCatalog, OurVariant } from "../../../lib/marketplaces/import/matching"
import type { RemoteProduct } from "../../../lib/marketplaces/import/types"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { marketplaceOf } from "../listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Our side of the scan (adr/0092 Ek 2026-12-03 §3): our variants whose
 * barcode or SKU a remote variant names (looked up in its usual
 * spellings: the database compares exactly), and the channel's listings
 * already there. Read in chunks; nothing written.
 */

const CHUNK = 500

const chunks = <T>(items: readonly T[]): T[][] => {
  const out: T[][] = []
  for (let start = 0; start < items.length; start += CHUNK) {
    out.push(items.slice(start, start + CHUNK))
  }
  return out
}

interface VariantRow {
  id: string
  product_id: string
  sku?: string | null
  barcode?: string | null
  ean?: string | null
  upc?: string | null
}

const add = (map: Map<string, OurVariant[]>, key: string | null, variant: OurVariant) => {
  if (key === null) {
    return
  }
  const list = map.get(key) ?? []
  if (!list.some((each) => each.variant_id === variant.variant_id)) {
    list.push(variant)
  }
  map.set(key, list)
}

/** Our variants by code, read for the codes the products name. */
export async function ourVariants(
  container: Container,
  products: readonly RemoteProduct[]
): Promise<Pick<OurCatalog, "byBarcode" | "bySku">> {
  const barcodes = new Set<string>()
  const skus = new Set<string>()
  for (const product of products) {
    for (const variant of product.variants) {
      for (const spelling of variant.barcode ? codeSpellings(variant.barcode) : []) {
        barcodes.add(spelling)
      }
      for (const spelling of variant.stockCode ? codeSpellings(variant.stockCode) : []) {
        skus.add(spelling)
      }
    }
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const byBarcode = new Map<string, OurVariant[]>()
  const bySku = new Map<string, OurVariant[]>()
  const fields = ["id", "product_id", "sku", "barcode", "ean", "upc"]
  const keep = (row: VariantRow) => {
    const barcode = row.ean ?? row.barcode ?? row.upc ?? null
    const variant: OurVariant = {
      variant_id: row.id,
      product_id: row.product_id,
      barcode,
      sku: row.sku ?? null,
    }
    for (const code of [row.ean, row.barcode, row.upc]) {
      add(byBarcode, codeKey(code), variant)
    }
    add(bySku, codeKey(row.sku), variant)
  }
  for (const chunk of chunks([...barcodes])) {
    const { data } = await query.graph({
      entity: "product_variant",
      fields,
      filters: { $or: [{ ean: chunk }, { barcode: chunk }, { upc: chunk }] },
    })
    ;(data as VariantRow[]).forEach(keep)
  }
  for (const chunk of chunks([...skus])) {
    const { data } = await query.graph({
      entity: "product_variant",
      fields,
      filters: { sku: chunk },
    })
    ;(data as VariantRow[]).forEach(keep)
  }
  return { byBarcode, bySku }
}

/** The channel's listings now: by key, and the variants that have one. */
export async function channelListings(
  container: Container,
  channel: MarketplaceChannelName
): Promise<Pick<OurCatalog, "linkedKeys" | "linkedVariants">> {
  const rows = await marketplaceOf(container).listMarketplaceListings(
    { channel, market: DEFAULT_MARKET },
    { select: ["variant_id", "product_id", "remote_key"], take: null }
  )
  const linkedKeys = new Map<string, { variant_id: string; product_id: string }>()
  for (const row of rows) {
    const key = codeKey(row.remote_key)
    if (key !== null) {
      linkedKeys.set(key, { variant_id: row.variant_id, product_id: row.product_id })
    }
  }
  return { linkedKeys, linkedVariants: new Set(rows.map((row) => row.variant_id)) }
}

/** A product's variants with their codes and options (a link to the shop's chosen product). */
export async function productVariants(container: Container, productId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: [
      "id",
      "product_id",
      "sku",
      "barcode",
      "ean",
      "upc",
      "options.value",
      "options.option.title",
    ],
    filters: { product_id: productId },
  })
  return (
    data as (VariantRow & {
      options?: ({ value?: string; option?: { title?: string } | null } | null)[] | null
    })[]
  ).map((row) => ({
    variant_id: row.id,
    product_id: row.product_id,
    barcode: row.ean ?? row.barcode ?? row.upc ?? null,
    sku: row.sku ?? null,
    options: Object.fromEntries(
      (row.options ?? []).flatMap((each) =>
        each?.option?.title && each.value !== undefined ? [[each.option.title, each.value]] : []
      )
    ),
  }))
}
