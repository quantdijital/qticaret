import { z } from "@medusajs/framework/zod"
import type { SeoFillField } from "../../../../lib/ai/bulk-seo"
import { SEO_FILL_FIELDS } from "../../../../lib/ai/bulk-seo"
import { sentence } from "../../../../lib/ai/chat/actions/texts"
import { ActionRunError, STALE } from "../../../../lib/ai/chat/actions/types"
import type {
  ActionContext,
  ActionOutcome,
  ExecOutcome,
  Stale,
} from "../../../../lib/ai/chat/actions/types"
import { errorSummary, logger } from "../../../../lib/logging"
import { upsertSeoMetaWorkflow } from "../../../seo/upsert-seo-meta"
import { STOP_KEYS, errorKeyOf } from "../../bulk-run"
import { decideSuggestion } from "../../decide-suggestion"
import { suggestTextWorkflow } from "../../suggest-text"
import { fieldTextProblems } from "./fields"
import { auditRecord } from "./records"
import { emptyFields, isEmpty, readSeoRecords } from "./seo-fill"
import type { SeoFillPayload, SeoFillRow, SeoFillType } from "./seo-fill"

/**
 * `seo.fill_missing`'s run and undo (adr/0093 Ek 2026-12-06). Each record
 * read again: only fields still empty are asked for, one text a field
 * through `suggestTextWorkflow` (the approver's role and the task's flag,
 * the service, the credit claimed, the gate and the usage row, as a single
 * ask), the suggestion taken (`decideSuggestion`: it leaves the review
 * list), and the record read once more just before it is written: a field
 * filled during the ask is left as it is. A few records at a time. Out of
 * credits, past the day's limit or with no service, the rest is skipped
 * and the result says so; nothing written at all fails with that reason.
 * Undo empties what it wrote, only where the field still holds its text.
 */

/** Records asked for at once: an approval's click waits for the run. */
const AT_ONCE = 3

/** What `STOP_KEYS` leaves out and also ends every later ask: the platform's credits. */
const CREDIT_STOPS: ReadonlySet<string> = new Set([
  "ai.credits_exhausted",
  "ai.credits_daily_cap",
  "ai.platform_unavailable",
])

const isStop = (key: string): boolean => STOP_KEYS.has(key) || CREDIT_STOPS.has(key)

export interface Written {
  entity_type: SeoFillType
  id: string
  field: SeoFillField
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

type AskOutcome = { text: string; suggestion: string | null } | { stop: string } | null

/** One text for one field: the gated first candidate and its suggestion's id; null when refused or failed. */
async function ask(
  context: ActionContext,
  type: SeoFillType,
  id: string,
  field: SeoFillField
): Promise<AskOutcome> {
  try {
    const { result } = await suggestTextWorkflow(context.container).run({
      input: { task: field, entity_type: type, entity_id: id, user_id: context.user_id },
    })
    const text = result.text?.trim() ?? ""
    if (result.status !== "draft" || text === "" || fieldTextProblems(field, text).length > 0) {
      return null
    }
    return { text, suggestion: result.id }
  } catch (error) {
    const key = errorKeyOf(error)
    if (isStop(key)) {
      return { stop: key }
    }
    logger.warn({ event: "ai.chat_seo_fill_failed", key, err: errorSummary(error) })
    return null
  }
}

/** The suggestion taken (written) or let go (not): either way it leaves the review list. */
async function settleSuggestion(
  context: ActionContext,
  id: string | null,
  taken: boolean
): Promise<void> {
  if (id === null) {
    return
  }
  try {
    await decideSuggestion(context.container, {
      id,
      decision: taken ? "accept" : "dismiss",
      ...(taken ? { candidate_index: 0 } : {}),
      user_id: context.user_id,
    })
  } catch (error) {
    logger.warn({ event: "ai.chat_seo_fill_decide_failed", err: errorSummary(error) })
  }
}

interface Tally {
  written: Written[]
  records: number
  failed: number
  skipped: number
  stopped: string | null
}

async function fillOne(context: ActionContext, type: SeoFillType, row: SeoFillRow, tally: Tally) {
  const [before] = await readSeoRecords(context.container, type, [row.id])
  const fields = before === undefined ? [] : emptyFields(before, row.fields)
  if (fields.length === 0) {
    // Gone or filled since the card: nothing asked, nothing spent
    tally.skipped += 1
    return
  }
  const texts: { field: SeoFillField; text: string; suggestion: string | null }[] = []
  for (const field of fields) {
    if (tally.stopped !== null) {
      break
    }
    const got = await ask(context, type, row.id, field)
    if (got !== null && "stop" in got) {
      tally.stopped = got.stop
    } else if (got !== null) {
      texts.push({ field, ...got })
    }
  }
  // Read once more: a field filled during the ask stays as it is
  const [now] = await readSeoRecords(context.container, type, [row.id])
  const writable = texts.filter((each) => now !== undefined && isEmpty(now[each.field]))
  for (const each of texts.filter((one) => !writable.includes(one))) {
    await settleSuggestion(context, each.suggestion, false)
  }
  if (writable.length === 0) {
    tally[texts.length === 0 && tally.stopped === null ? "failed" : "skipped"] += 1
    return
  }
  await upsertSeoMetaWorkflow(context.container).run({
    input: {
      entity_type: type,
      entity_id: row.id,
      values: Object.fromEntries(writable.map((each) => [each.field, each.text])),
    },
  })
  for (const each of writable) {
    await settleSuggestion(context, each.suggestion, true)
    tally.written.push({ entity_type: type, id: row.id, field: each.field, value: each.text })
  }
  tally.records += 1
  // Kept after each record: a run cut short stays undoable for what it wrote
  await context.progress?.({ written: [...tally.written] })
  await auditRecord(
    context,
    "seo.fill_missing",
    { type: `seo_${type}`, id: row.id },
    {
      fields: writable.map((each) => each.field),
    }
  )
}

const STOP_WORDS: Readonly<Record<string, { tr: string; en: string }>> = {
  credits: {
    tr: " Yapay zekâ kredisi ya da günlük sınır bittiği için kalanlar atlandı.",
    en: " The rest were skipped as the AI credits or the day's limit ran out.",
  },
  other: {
    tr: " Yapay zekâ servisi kullanılamadığı için kalanlar atlandı.",
    en: " The rest were skipped as the AI service could not be used.",
  },
}

export async function runSeoFill(
  context: ActionContext,
  payload: SeoFillPayload
): Promise<ExecOutcome | Stale> {
  const tally: Tally = { written: [], records: 0, failed: 0, skipped: 0, stopped: null }
  let next = 0
  const worker = async () => {
    while (tally.stopped === null) {
      const row = payload.rows[next]
      next += 1
      if (row === undefined) {
        return
      }
      try {
        await fillOne(context, payload.entity_type, row, tally)
      } catch (error) {
        tally.failed += 1
        logger.warn({ event: "ai.chat_seo_fill_write_failed", err: errorSummary(error) })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, payload.rows.length) }, worker))
  const notAsked = Math.max(0, payload.rows.length - next)
  if (tally.records === 0) {
    if (tally.stopped !== null) {
      // The package's monthly operations: its own sentence (the generic one has blanks to fill)
      throw new ActionRunError(
        tally.stopped === "plan.limit_reached" ? "ai.action_ai_quota" : tally.stopped
      )
    }
    if (tally.failed === 0) {
      // Every record filled or gone since the card
      return STALE
    }
    throw new ActionRunError("ai.action_failed")
  }
  const stop =
    tally.stopped === null
      ? ""
      : ((CREDIT_STOPS.has(tally.stopped) ||
        tally.stopped === "ai.daily_limit_reached" ||
        tally.stopped === "plan.limit_reached"
          ? STOP_WORDS["credits"]
          : STOP_WORDS["other"])?.[context.locale] ?? "")
  return {
    changed: tally.records,
    failed: tally.failed + tally.skipped + notAsked,
    text:
      sentence(
        {
          tr: "{n} kaydın boş SEO metinleri yazıldı ({f} alan).",
          en: "The empty SEO texts of {n} records were written ({f} fields).",
        },
        context.locale,
        { n: tally.records, f: tally.written.length }
      ) + stop,
    undo: { written: tally.written },
  }
}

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
      logger.warn({ event: "ai.chat_seo_fill_undo_failed", err: errorSummary(error) })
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
