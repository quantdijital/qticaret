import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { SEO_FILL_FIELDS, SEO_FILL_MAX } from "../../../../lib/ai/bulk-seo"
import type { SeoFillField } from "../../../../lib/ai/bulk-seo"
import { findAiTask } from "../../../../lib/ai/registry/tasks"
import {
  columnOf,
  label,
  numberText,
  sentence,
  warning,
} from "../../../../lib/ai/chat/actions/texts"
import type {
  ActionContext,
  ActionKindDef,
  ProposeResult,
} from "../../../../lib/ai/chat/actions/types"
import { SEO_ENTITIES } from "../../../seo/entities"
import { readQuota } from "../../bulk-seo/read"
import { taskFlagOpen } from "../../connections"
import { runSeoFill } from "./seo-fill-run"
import { undoSeoFill } from "./seo-fill-undo"

/**
 * `seo.fill_missing` (adr/0093 Ek 2026-12-06): the EMPTY search title and
 * description of products, categories or content pages written by the AI
 * core. Nothing is asked of a model when it is proposed: the card names
 * the records, the empty fields and the most credits it may spend; the
 * texts are asked only once approved (`seo-fill-run.ts`), each through
 * the single ask's workflow (its gate, its length rules from the
 * advisor, its credit), and a field that is filled meanwhile is never
 * written over. At most `SEO_FILL_MAX` records an action.
 */

export const SEO_FILL_TYPES = ["product", "category", "page"] as const
export type SeoFillType = (typeof SEO_FILL_TYPES)[number]

/** Records the server reads to find empty ones when the model names none. */
const SCAN = 1_000

const ID_OF: Readonly<Record<SeoFillType, RegExp>> = {
  product: /^prod_[0-9A-Za-z]{1,60}$/,
  category: /^pcat_[0-9A-Za-z]{1,60}$/,
  page: /^cnt_[0-9A-Za-z]{1,60}$/,
}

const Params = z
  .object({
    entity_type: z.enum(SEO_FILL_TYPES),
    ids: z.array(z.string().min(3).max(80)).min(1).max(SEO_FILL_MAX).optional(),
    fields: z.array(z.enum(SEO_FILL_FIELDS)).min(1).max(2).optional(),
  })
  .strict()
type Params = z.infer<typeof Params>

export interface SeoFillRow {
  id: string
  name: string
  fields: SeoFillField[]
}

export const SeoFillPayload = z
  .object({
    entity_type: z.enum(SEO_FILL_TYPES),
    rows: z
      .array(
        z.object({ id: z.string(), name: z.string(), fields: z.array(z.enum(SEO_FILL_FIELDS)) })
      )
      .max(SEO_FILL_MAX),
    credits: z.number().int().min(0),
  })
  .strict()
export type SeoFillPayload = z.infer<typeof SeoFillPayload>

export interface SeoRecord {
  id: string
  name: string
  seo_title: string | null
  seo_description: string | null
}

const NAME_FIELD: Readonly<Record<SeoFillType, string>> = {
  product: "title",
  category: "name",
  page: "title",
}

/** The records with their search texts now: these ids, or the first `SCAN` of the kind. */
export async function readSeoRecords(
  container: Pick<MedusaContainer, "resolve">,
  type: SeoFillType,
  ids: readonly string[] | null
): Promise<SeoRecord[]> {
  const spec = SEO_ENTITIES[type]
  const name = NAME_FIELD[type]
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: spec.entity,
    fields: ["id", name, "seo_meta.seo_title", "seo_meta.seo_description"],
    filters: {
      ...(ids === null ? {} : { id: [...ids] }),
      ...("kind" in spec ? { kind: spec.kind } : {}),
    },
    pagination: { take: ids === null ? SCAN : ids.length, skip: 0 },
  })
  return (data as Record<string, unknown>[]).map((row) => {
    const seo = row["seo_meta"] as {
      seo_title?: string | null
      seo_description?: string | null
    } | null
    return {
      id: String(row["id"]),
      name: typeof row[name] === "string" ? row[name] : "",
      seo_title: seo?.seo_title ?? null,
      seo_description: seo?.seo_description ?? null,
    }
  })
}

/** Whether a field is empty: nothing, or blanks only. */
export const isEmpty = (value: string | null | undefined): boolean =>
  value === null || value === undefined || value.trim() === ""

/** The asked fields still empty on the record. */
export const emptyFields = (record: SeoRecord, fields: readonly SeoFillField[]): SeoFillField[] =>
  fields.filter((field) => isEmpty(record[field]))

/** The most credits the rows may spend: each field's own task price. */
export const creditsOf = (rows: readonly SeoFillRow[]): number =>
  rows.reduce(
    (total, row) =>
      total + row.fields.reduce((sum, field) => sum + (findAiTask(field)?.credits ?? 1), 0),
    0
  )

const FIELD_WORDS: Readonly<Record<SeoFillField, { tr: string; en: string }>> = {
  seo_title: { tr: "SEO başlığı", en: "SEO title" },
  seo_description: { tr: "SEO açıklaması", en: "SEO description" },
}

export const fieldWords = (fields: readonly SeoFillField[], locale: ActionContext["locale"]) =>
  fields.map((field) => FIELD_WORDS[field][locale]).join(", ")

const TYPE_WORDS: Readonly<Record<SeoFillType, { tr: string; en: string }>> = {
  product: { tr: "Ürün", en: "Product" },
  category: { tr: "Kategori", en: "Category" },
  page: { tr: "Sayfa", en: "Page" },
}

/** Today's text asks left (the day's ceiling: the month's depends on how it is paid, seen at the run). */
async function dayLeft(container: Pick<MedusaContainer, "resolve">): Promise<number> {
  const quota = await readQuota(container)
  return Math.max(0, quota.daily.limit - quota.daily.used)
}

async function proposeSeoFill(context: ActionContext, params: Params): Promise<ProposeResult> {
  const fields = params.fields ?? [...SEO_FILL_FIELDS]
  for (const field of fields) {
    const task = findAiTask(field)
    if (!task?.roles.includes(context.role)) {
      return {
        ok: false,
        error: "not_allowed_for_role",
        hint: "The person's role cannot ask for search texts.",
      }
    }
    if (!(await taskFlagOpen(context.container, task))) {
      return { ok: false, error: "feature_off", hint: "AI search texts are off in this shop." }
    }
  }
  const type = params.entity_type
  const wanted = params.ids === undefined ? null : [...new Set(params.ids)]
  if (wanted?.some((id) => !ID_OF[type].test(id))) {
    return {
      ok: false,
      error: "invalid_id",
      hint: `Ids of a ${type} only, as the tools gave them.`,
    }
  }
  const records = await readSeoRecords(context.container, type, wanted)
  const missing = wanted?.filter((id) => !records.some((record) => record.id === id)) ?? []
  if (missing.length > 0) {
    return {
      ok: false,
      error: `${type}_not_found`,
      hint: `Unknown ids: ${missing.slice(0, 5).join(", ")}.`,
    }
  }
  const all = records
    .map((record) => ({ id: record.id, name: record.name, fields: emptyFields(record, fields) }))
    .filter((row) => row.fields.length > 0)
  if (all.length === 0) {
    return {
      ok: false,
      error: "nothing_to_fill",
      hint: "Every asked search text is already filled; nothing is written over.",
    }
  }
  const rows = all.slice(0, SEO_FILL_MAX)
  const asks = rows.reduce((total, row) => total + row.fields.length, 0)
  const left = await dayLeft(context.container)
  if (left === 0) {
    return {
      ok: false,
      error: "ai.daily_limit_reached",
      hint: "Today's AI limit is used up; try tomorrow.",
    }
  }
  const credits = creditsOf(rows)
  const payload: SeoFillPayload = { entity_type: type, rows, credits }
  return {
    ok: true,
    proposal: {
      payload,
      preview: previewOf(payload, context, {
        asks,
        left,
        more: all.length - rows.length,
        unchanged: records.length - all.length,
        wanted: wanted !== null,
      }),
    },
  }
}

function previewOf(
  payload: SeoFillPayload,
  context: ActionContext,
  counts: { asks: number; left: number; more: number; unchanged: number; wanted: boolean }
) {
  const { locale } = context
  const examples = payload.rows
    .slice(0, 3)
    .map((row) => row.name)
    .join(", ")
  return {
    summary: sentence(
      {
        tr: "{n} kaydın boş SEO metinleri onaydan sonra yapay zekâyla yazılacak (en çok {c} kredi). Örnek: {e}.",
        en: "The empty SEO texts of {n} records will be written by AI after approval ({c} credits at most). E.g. {e}.",
      },
      locale,
      { n: payload.rows.length, c: numberText(payload.credits, locale), e: examples }
    ),
    fields: [
      { label: label("record_kind", locale), value: TYPE_WORDS[payload.entity_type][locale] },
      { label: label("records", locale), value: String(payload.rows.length) },
      { label: label("credits", locale), value: numberText(payload.credits, locale) },
    ],
    table: {
      columns: [columnOf("record", "text", locale), columnOf("fields", "text", locale)],
      rows: payload.rows.map((row) => ({
        record: row.name,
        fields: fieldWords(row.fields, locale),
      })),
    },
    counts: {
      targets: payload.rows.length + (counts.wanted ? counts.unchanged : 0),
      changed: payload.rows.length,
      unchanged: counts.wanted ? counts.unchanged : 0,
      skipped: 0,
    },
    warnings: [
      warning("ai_credits", locale, payload.credits),
      warning("empty_only", locale),
      ...(counts.left < counts.asks ? [warning("quota_short", locale, counts.left)] : []),
      ...(counts.more > 0 ? [warning("more_left", locale, counts.more)] : []),
    ],
    body: null,
    reversible: true,
    screen: "settings.seo.advisor",
    target: null,
  }
}

export const fillSeoAction: ActionKindDef<Params> = {
  kind: "seo.fill_missing",
  params: Params,
  permission: ["POST", "/admin/ai/seo-fill"],
  undoable: true,
  propose: proposeSeoFill,
  execute: (context, stored) => runSeoFill(context, SeoFillPayload.parse(stored)),
  undo: (context, _payload, undo) => undoSeoFill(context, undo),
}
