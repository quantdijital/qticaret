import { GROUP_IMAGES_MAX } from "./types"
import type { RemoteProduct, RemoteProductRow, RemoteVariant } from "./types"

/**
 * The scan's rows folded into remote products (moved from `matching.ts`
 * to keep it under the file limit; unchanged). Pure.
 */

/** The characters a row's heavy content holds (description, attributes, picture addresses). */
const contentSize = (row: Pick<RemoteProductRow, "description" | "attributes" | "images">) =>
  (row.description?.length ?? 0) +
  Object.entries(row.attributes).reduce((sum, [key, value]) => sum + key.length + value.length, 0) +
  row.images.reduce((sum, url) => sum + url.length, 0)

/**
 * Rows folded into their groups as a page comes (review O3: a scan holds
 * the groups, never every row): a group's first row gives its shared
 * fields and heavy content, a later one only its variant and new pictures
 * (up to `GROUP_IMAGES_MAX`). The heavy content kept, in characters.
 */
export function foldRows(
  groups: Map<string, RemoteProduct>,
  rows: readonly RemoteProductRow[]
): number {
  let added = 0
  for (const row of rows) {
    const variant: RemoteVariant = {
      listingKey: row.listingKey,
      barcode: row.barcode,
      stockCode: row.stockCode,
      remoteListingId: row.remoteListingId,
      options: row.options,
      quantity: row.quantity,
      salePrice: row.salePrice,
      listPrice: row.listPrice,
      vatRate: row.vatRate,
      state: row.state,
    }
    const group = groups.get(row.groupKey)
    if (group) {
      group.variants.push(variant)
      for (const url of row.images) {
        if (group.images.length < GROUP_IMAGES_MAX && !group.images.includes(url)) {
          group.images.push(url)
          added += url.length
        }
      }
      // A group is archived only when every variant is
      if (group.state === "archived" && row.state !== "archived") {
        group.state = row.state
      }
      continue
    }
    groups.set(row.groupKey, {
      groupKey: row.groupKey,
      title: row.title,
      description: row.description,
      brand: row.brand,
      category: row.category,
      attributes: row.attributes,
      images: [...new Set(row.images)].slice(0, GROUP_IMAGES_MAX),
      state: row.state,
      dimensionalWeight: row.dimensionalWeight,
      variants: [variant],
    })
    added += contentSize(row)
  }
  return added
}

/** Rows grouped by their group key, in the order met; a group's first row gives its shared fields. */
export function groupRows(rows: readonly RemoteProductRow[]): RemoteProduct[] {
  const groups = new Map<string, RemoteProduct>()
  foldRows(groups, rows)
  return [...groups.values()]
}
