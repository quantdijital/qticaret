import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import type { ActionContext } from "../../../../lib/ai/chat/actions/types"
import { errorSummary, logger } from "../../../../lib/logging"
import type { BulkDiff } from "../../../catalog/bulk-edit/plan-result"
import { upsertSeoMetaWorkflow } from "../../../seo/upsert-seo-meta"
import { auditProduct } from "./product-bulk"

/**
 * `products.update_fields`' writes (adr/0093 Ek 2026-12-04): as the panel
 * writes them, the name through Medusa's product update, the SEO texts
 * through the SEO save; each product written audited on its own and kept
 * on the action's row as it goes.
 */

export const TEXT_FIELDS = ["title", "seo_title", "seo_description"] as const
export type TextField = (typeof TEXT_FIELDS)[number]

export interface FieldChange {
  product_id: string
  product: string
  field: TextField
  before: string | null
  after: string
}

async function writeChange(
  context: ActionContext,
  productId: string,
  changes: readonly { field: TextField; value: string | null }[]
) {
  const title = changes.find((each) => each.field === "title")
  if (title !== undefined && title.value !== null) {
    await updateProductsWorkflow(context.container).run({
      input: { selector: { id: productId }, update: { title: title.value } },
    })
  }
  const seo = changes.filter((each) => each.field !== "title")
  if (seo.length > 0) {
    await upsertSeoMetaWorkflow(context.container).run({
      input: {
        entity_type: "product",
        entity_id: productId,
        values: Object.fromEntries(seo.map((each) => [each.field, each.value])),
      },
    })
  }
}

/**
 * Writes each product's fields toward `after` (a confirm) or `before` (an
 * undo); counts the products written and failed.
 */
export async function writeAll(
  context: ActionContext,
  changes: readonly FieldChange[],
  toward: "after" | "before"
): Promise<{ changed: number; failed: number }> {
  let changed = 0
  let failed = 0
  const written: FieldChange[] = []
  const from = toward === "after" ? "before" : "after"
  for (const id of [...new Set(changes.map((each) => each.product_id))]) {
    const own = changes.filter((each) => each.product_id === id)
    try {
      await writeChange(
        context,
        id,
        own.map((each) => ({ field: each.field, value: each[toward] }))
      )
      changed += 1
      written.push(...own)
      const diff: BulkDiff = Object.fromEntries(
        own.map((each) => [each.field, { before: each[from], after: each[toward] }])
      )
      const kind = toward === "after" ? "products.update_fields" : "products.update_fields.undo"
      await auditProduct(context, kind, id, diff)
      // Kept on the row after each product: a run cut short stays undoable for what it wrote
      await context.progress?.({ changes: written })
    } catch (error) {
      failed += 1
      logger.warn({ event: "ai.chat_action_write_failed", productId: id, err: errorSummary(error) })
    }
  }
  return { changed, failed }
}
