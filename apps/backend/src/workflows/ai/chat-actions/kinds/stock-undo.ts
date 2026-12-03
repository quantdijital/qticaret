import { sentence } from "../../../../lib/ai/chat/actions/texts"
import type { ActionContext, ActionOutcome } from "../../../../lib/ai/chat/actions/types"
import { planContext } from "../../../catalog/bulk-edit/context"
import { bulkProducts } from "../../../catalog/bulk-edit/products"
import type { BulkProduct } from "../../../catalog/bulk-edit/products"
import type { LevelAdjustment } from "../../../stock/write-levels"
import type { Written } from "./bulk-kind"
import { writeOne } from "./product-bulk"
import type { WriteTally } from "./product-bulk"

/**
 * A stock action undone (adr/0093 Ek 2026-12-04): each level the action
 * moved goes back by the same amount, under the item's lock, and only
 * where its count is still what the action left. A level that moved
 * since (a sale, a return) is left as it is and counted as not undone.
 */

const levelOf = (product: BulkProduct, item: string, location: string): number | null => {
  for (const variant of product.variants ?? []) {
    for (const each of variant.inventory_items ?? []) {
      if (each.inventory_item_id === item) {
        const level = each.inventory?.location_levels?.find((one) => one.location_id === location)
        return level === undefined ? null : Number(level.stocked_quantity)
      }
    }
  }
  return null
}

/** The levels to move back on one product, and how many moved since. */
export function stockBack(
  product: BulkProduct,
  written: Written,
  location: string
): { adjust: LevelAdjustment[]; moved: number } {
  const adjust: LevelAdjustment[] = []
  let moved = 0
  for (const [key, diff] of Object.entries(written.diff)) {
    const item = key.split(":")[1] ?? ""
    const after = typeof diff.after === "number" ? diff.after : null
    const before = typeof diff.before === "number" ? diff.before : 0
    const now = levelOf(product, item, location)
    if (after === null || now === null || now !== after || before === after) {
      moved += 1
      continue
    }
    adjust.push({ inventory_item_id: item, location_id: location, adjustment: before - after })
  }
  return { adjust, moved }
}

export async function stockUndo(
  context: ActionContext,
  _payload: Record<string, unknown>,
  written: Written[]
): Promise<ActionOutcome> {
  const { locationId } = await planContext(
    context.container,
    { action: "stock", mode: "adjust", value: 1 },
    false
  )
  const products = new Map(
    (
      await bulkProducts(
        context.container,
        written.map((each) => each.id),
        "stock"
      )
    ).map((row) => [row.id, row])
  )
  const tally: WriteTally = { changed: 0, failed: 0, written: [] }
  let moved = 0
  for (const each of written) {
    const product = products.get(each.id)
    if (product === undefined || locationId === null) {
      moved += 1
      continue
    }
    const back = stockBack(product, each, locationId)
    moved += back.moved
    if (back.adjust.length > 0) {
      const diff = Object.fromEntries(
        Object.entries(each.diff).map(([key, value]) => [
          key,
          { before: value.after, after: value.before },
        ])
      )
      await writeOne(
        context,
        "products.update_stock.undo",
        each.id,
        { action: "stock", create: [], update: [], adjust: back.adjust },
        diff,
        tally
      )
    }
  }
  return {
    changed: tally.changed,
    failed: tally.failed + moved,
    text: sentence(
      { tr: "{n} ürünün stoğu eski haline döndü.", en: "Stock of {n} products was put back." },
      context.locale,
      { n: tally.changed }
    ),
  }
}
