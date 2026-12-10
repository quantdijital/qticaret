import { createHash } from "node:crypto"
import { serverErrorMessage } from "../../../../lib/errors/messages"
import { errorSummary, logger } from "../../../../lib/logging"
import type { AssistantLocale } from "../../../../lib/ai/assistant/tools/types"
import { stateWord, warning } from "../../../../lib/ai/chat/actions/texts"
import type { RowState } from "../../../../lib/ai/chat/actions/texts"
import type { ActionContext, ActionPreview } from "../../../../lib/ai/chat/actions/types"
import { AUDIT_LOG_MODULE } from "../../../../modules/audit-log"
import type AuditLogModuleService from "../../../../modules/audit-log/service"
import type { BulkChange } from "../../../catalog/bulk-edit/change"
import { planContext } from "../../../catalog/bulk-edit/context"
import { planBulkChange } from "../../../catalog/bulk-edit/plan"
import type { BulkDiff, BulkPlan, BulkWrite, PlanContext } from "../../../catalog/bulk-edit/plan"
import { bulkProducts } from "../../../catalog/bulk-edit/products"
import type { BulkProduct } from "../../../catalog/bulk-edit/products"
import { writeBulkChange } from "../../../catalog/bulk-edit/write"
import { publishGate } from "../../../seo/advisor/publish-gate"

/**
 * The product actions that are the panel's bulk edit (F3.10) by another
 * door: the same reads (`bulkProducts`), the same plan per product
 * (`planBulkChange`), the same writes (`writeBulkChange`, the product
 * page's workflows) and the publish gate where the bulk edit asks it.
 * What the card showed is held by a digest of every product's plan: at
 * confirm the plans are made again from the products as they are, and a
 * different digest writes nothing (`ai.action_stale`).
 */

export interface Planned {
  product: BulkProduct
  plan: BulkPlan
  /** Held back by the SEO publish gate (taking a product live only). */
  blocked: boolean
}

/** Every named product planned, in the order named; gone ones are planned as skipped. */
export async function planAll(
  context: ActionContext,
  ids: readonly string[],
  change: BulkChange,
  plan: PlanContext
): Promise<Planned[]> {
  const found = new Map(
    (await bulkProducts(context.container, ids, change.action)).map((row) => [row.id, row])
  )
  const isBlocked =
    change.action === "status" && change.status === "published"
      ? await publishGate(context.container)
      : null
  const planned: Planned[] = []
  for (const id of ids) {
    const product = found.get(id)
    if (product === undefined) {
      planned.push({
        product: { id, handle: id, title: id, status: "" },
        plan: { kind: "skipped", key: "bulk_edit.product_missing" },
        blocked: false,
      })
      continue
    }
    const each = planBulkChange(product, change, plan)
    const blocked = each.kind === "write" && isBlocked !== null && (await isBlocked(id))
    planned.push({ product, plan: each, blocked })
  }
  return planned
}

/** The plans' digest: what the card showed, product by product. */
export function digestOf(planned: readonly Planned[]): string {
  const parts = planned.map(({ product, plan, blocked }) => [
    product.id,
    plan.kind,
    plan.kind === "write" ? plan.diff : plan.kind === "skipped" ? plan.key : null,
    blocked,
  ])
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex")
}

export const stateOf = (each: Planned): RowState =>
  each.plan.kind === "write" && !each.blocked
    ? "change"
    : each.plan.kind === "unchanged"
      ? "unchanged"
      : "skipped"

export const noteOf = (each: Planned, locale: AssistantLocale): string | null =>
  each.blocked
    ? serverErrorMessage("seo.publish_gate_blocked", locale)
    : each.plan.kind === "skipped"
      ? serverErrorMessage(each.plan.key, locale)
      : null

export function countsOf(planned: readonly Planned[]): ActionPreview["counts"] {
  const counts = { targets: planned.length, changed: 0, unchanged: 0, skipped: 0 }
  for (const each of planned) {
    const state = stateOf(each)
    counts[state === "change" ? "changed" : state] += 1
  }
  return counts
}

/** The warnings every product action's card carries: how many stay and are skipped. */
export function commonWarnings(
  counts: ActionPreview["counts"],
  locale: AssistantLocale,
  blocked: number
): ActionPreview["warnings"] {
  return [
    ...(blocked > 0 ? [warning("publish_gate", locale, blocked)] : []),
    ...(counts.unchanged > 0 ? [warning("unchanged_some", locale, counts.unchanged)] : []),
    ...(counts.skipped - blocked > 0
      ? [warning("skipped_some", locale, counts.skipped - blocked)]
      : []),
  ]
}

export const stateCells = (each: Planned, locale: AssistantLocale) => ({
  state: stateWord(stateOf(each), locale),
  note: noteOf(each, locale),
})

/** Per product written: an audit entry as the bulk edit's, naming the action. */
export async function auditProduct(
  context: ActionContext,
  kind: string,
  productId: string,
  diff: BulkDiff
): Promise<void> {
  try {
    await context.container.resolve<AuditLogModuleService>(AUDIT_LOG_MODULE).record({
      kind: "mutation",
      action: "ai.chat_action_product",
      actor_type: "user",
      actor_id: context.user_id,
      resource_type: "product",
      resource_id: productId,
      changes: {
        via: "assistant",
        action_id: context.action_id,
        kind,
        diff,
        // Run at its planned time by the minute job, in the approver's name
        ...(context.scheduled === true ? { executed_by: "scheduler" } : {}),
      },
    })
  } catch (error) {
    // A change written stays written: its audit entry failing is logged, not undone
    logger.error({ event: "audit.write_failed", productId, err: errorSummary(error) })
  }
}

export interface WriteTally {
  changed: number
  failed: number
  /** The products written, with what changed: what an undo needs. */
  written: { id: string; diff: BulkDiff }[]
}

/** One product's write through the bulk edit's own writer, audited; a failure costs that product. */
export async function writeOne(
  context: ActionContext,
  kind: string,
  productId: string,
  write: BulkWrite,
  diff: BulkDiff,
  tally: WriteTally
): Promise<void> {
  try {
    await writeBulkChange(context.container, productId, write, {
      job_id: context.action_id,
      actor_id: context.user_id,
    })
    tally.changed += 1
    tally.written.push({ id: productId, diff })
    await auditProduct(context, kind, productId, diff)
  } catch (error) {
    tally.failed += 1
    logger.warn({ event: "ai.chat_action_write_failed", productId, err: errorSummary(error) })
  }
}

/** The plans' writes, product by product. */
export async function writePlanned(
  context: ActionContext,
  kind: string,
  planned: readonly Planned[]
): Promise<WriteTally> {
  const tally: WriteTally = { changed: 0, failed: 0, written: [] }
  for (const each of planned) {
    if (each.plan.kind === "write" && !each.blocked) {
      const before = tally.changed
      await writeOne(context, kind, each.product.id, each.plan.write, each.plan.diff, tally)
      // Kept on the row after each product: a run cut short stays undoable for what it wrote
      if (tally.changed > before) {
        await context.progress?.({ written: tally.written })
      }
    }
  }
  return tally
}

/** A change as the card planned it, again from the products as they are now; null when moved. */
export async function replan(
  context: ActionContext,
  ids: readonly string[],
  change: BulkChange,
  digest: string
): Promise<Planned[] | null> {
  // Planned first as the card was (nothing made); only an unmoved one is planned to write
  const checked = await planAll(
    context,
    ids,
    change,
    await planContext(context.container, change, false)
  )
  if (digestOf(checked) !== digest) {
    return null
  }
  return change.action === "tag"
    ? await planAll(context, ids, change, await planContext(context.container, change, true))
    : checked
}
