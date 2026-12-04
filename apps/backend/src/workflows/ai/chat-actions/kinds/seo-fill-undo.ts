import { z } from "@medusajs/framework/zod"
import { SEO_FILL_FIELDS } from "../../../../lib/ai/bulk-seo"
import { sentence } from "../../../../lib/ai/chat/actions/texts"
import type { ActionContext, ActionOutcome } from "../../../../lib/ai/chat/actions/types"
import { errorSummary, logger } from "../../../../lib/logging"
import { upsertSeoMetaWorkflow } from "../../../seo/upsert-seo-meta"
import { errorKeyOf } from "../../bulk-run"
import { auditRecord } from "./records"
import { readSeoRecords } from "./seo-fill"
import type { SeoFillType } from "./seo-fill"

/**
 * `seo.fill_missing`'s undo (adr/0093 Ek 2026-12-06): each field it wrote
 * emptied again, only where the field still holds its text, and that
 * held as the page's lock is (PR #701 security review D3: a hand's save
 * between the read and the write is never emptied).
 */

export interface Written {
  entity_type: SeoFillType
  id: string
  field: (typeof SEO_FILL_FIELDS)[number]
  value: string
}

const WrittenList = z.array(
  z.object({
    entity_type: z.enum(["product", "category", "page"]),
    id: z.string(),
    field: z.enum(SEO_FILL_FIELDS),
    value: z.string(),
  })
)

export async function undoSeoFill(
  context: ActionContext,
  undo: Record<string, unknown>
): Promise<ActionOutcome> {
  const written = WrittenList.parse(undo["written"] ?? [])
  const byRecord = new Map<string, Written[]>()
  for (const each of written) {
    const key = `${each.entity_type}:${each.id}`
    byRecord.set(key, [...(byRecord.get(key) ?? []), each])
  }
  let changed = 0
  let failed = 0
  for (const own of byRecord.values()) {
    const first = own[0]
    if (first === undefined) {
      continue
    }
    const [now] = await readSeoRecords(context.container, first.entity_type, [first.id])
    // Only a field still holding the text it wrote is emptied again
    const still = own.filter((each) => now?.[each.field] === each.value)
    if (still.length === 0) {
      failed += 1
      continue
    }
    try {
      await upsertSeoMetaWorkflow(context.container).run({
        input: {
          entity_type: first.entity_type,
          entity_id: first.id,
          values: Object.fromEntries(still.map((each) => [each.field, null])),
          expected: Object.fromEntries(still.map((each) => [each.field, each.value])),
        },
      })
      changed += 1
      await context.progress?.({})
      await auditRecord(
        context,
        "seo.fill_missing.undo",
        { type: `seo_${first.entity_type}`, id: first.id },
        {
          fields: still.map((each) => each.field),
        }
      )
    } catch (error) {
      failed += 1
      // Changed by a hand under the lock: left as it is, not a failure to log
      if (errorKeyOf(error) !== "seo.changed_meanwhile") {
        logger.warn({ event: "ai.chat_seo_fill_undo_failed", err: errorSummary(error) })
      }
    }
  }
  return {
    changed,
    failed,
    text: sentence(
      {
        tr: "{n} kaydın yazılan SEO metinleri yeniden boşaltıldı.",
        en: "The SEO texts written on {n} records were emptied again.",
      },
      context.locale,
      { n: changed }
    ),
  }
}
