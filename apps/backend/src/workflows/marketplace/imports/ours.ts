import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { codeKey } from "../../../lib/marketplaces/import/matching"
import type { ImportedGroup } from "../../../lib/marketplaces/import/imported"
import type { OurCatalog, OurVariant } from "../../../lib/marketplaces/import/matching"
import type { RemoteProduct } from "../../../lib/marketplaces/import/types"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { marketplaceOf } from "../listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Our side of the scan (adr/0092 Ek 2026-12-03 §3): our variants whose
 * barcode or SKU a remote variant names (compared trimmed, in any case,
 * as the scan compares them), and the channel's listings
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

/** A column compared as `codeKey` compares: trimmed, upper case (review O2: any case). */
const KEYED = (column: string) =>
  `upper(btrim(${column})) = ANY(ARRAY(SELECT jsonb_array_elements_text(?::jsonb)))`

/** Our live variants one of whose columns, compared by key, is one of `keys`. */
async function variantsByKey(
  container: Container,
  columns: readonly ("sku" | "barcode" | "ean" | "upc")[],
  keys: readonly string[]
): Promise<VariantRow[]> {
  const knex = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
  const list = JSON.stringify(keys)
  const found = await knex.raw<{ rows: VariantRow[] }>(
    `SELECT id, product_id, sku, barcode, ean, upc FROM product_variant
      WHERE deleted_at IS NULL AND (${columns.map(KEYED).join(" OR ")})`,
    columns.map(() => list)
  )
  return found.rows
}

/** Our variants by code, read for the codes the products name (any case, trimmed). */
export async function ourVariants(
  container: Container,
  products: readonly RemoteProduct[]
): Promise<Pick<OurCatalog, "byBarcode" | "bySku">> {
  const barcodes = new Set<string>()
  const skus = new Set<string>()
  for (const product of products) {
    for (const variant of product.variants) {
      const barcode = codeKey(variant.barcode)
      const sku = codeKey(variant.stockCode)
      if (barcode) barcodes.add(barcode)
      if (sku) skus.add(sku)
    }
  }
  const byBarcode = new Map<string, OurVariant[]>()
  const bySku = new Map<string, OurVariant[]>()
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
    ;(await variantsByKey(container, ["ean", "barcode", "upc"], chunk)).forEach(keep)
  }
  for (const chunk of chunks([...skus])) {
    ;(await variantsByKey(container, ["sku"], chunk)).forEach(keep)
  }
  return { byBarcode, bySku }
}

/**
 * The remote groups an import of this channel made a product of ours from
 * (`metadata.marketplace_import`, any run): a variant with no listing key
 * there is never linked, so its group would read as new or to link again.
 */
async function importedGroups(
  container: Container,
  channel: MarketplaceChannelName
): Promise<Map<string, ImportedGroup>> {
  const knex = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
  const found = await knex.raw<{ rows: { id: string; group_key: string | null }[] }>(
    `SELECT id, metadata -> 'marketplace_import' ->> 'group_key' AS group_key
       FROM product
      WHERE deleted_at IS NULL
        AND metadata -> 'marketplace_import' ->> 'channel' = ?`,
    [channel]
  )
  const rows = found.rows.flatMap((row) =>
    row.group_key ? [{ ...row, group_key: row.group_key }] : []
  )
  // Each product's variants' option values: a keyless variant added there since is not hidden (D3)
  const options = new Map<string, Record<string, string>[]>()
  for (let at = 0; at < rows.length; at += CHUNK) {
    for (const variant of await productVariants(
      container,
      rows.slice(at, at + CHUNK).map((row) => row.id)
    )) {
      options.set(variant.product_id, [...(options.get(variant.product_id) ?? []), variant.options])
    }
  }
  return new Map(
    rows.map((row) => [row.group_key, { product_id: row.id, options: options.get(row.id) ?? [] }])
  )
}

/** The channel's listings now: by key, and the variants that have one. */
export async function channelListings(
  container: Container,
  channel: MarketplaceChannelName
): Promise<Pick<OurCatalog, "linkedKeys" | "linkedVariants" | "importedGroups">> {
  const [rows, groups] = await Promise.all([
    marketplaceOf(container).listMarketplaceListings(
      { channel, market: DEFAULT_MARKET },
      { select: ["variant_id", "product_id", "remote_key"], take: null }
    ),
    importedGroups(container, channel),
  ])
  const linkedKeys = new Map<string, { variant_id: string; product_id: string }>()
  for (const row of rows) {
    const key = codeKey(row.remote_key)
    if (key !== null) {
      linkedKeys.set(key, { variant_id: row.variant_id, product_id: row.product_id })
    }
  }
  return {
    linkedKeys,
    linkedVariants: new Set(rows.map((row) => row.variant_id)),
    importedGroups: groups,
  }
}

/** A product's variants with their codes and options (a link to the shop's chosen product). */
export async function productVariants(container: Container, productId: string | string[]) {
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
