import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TRANSLATION_STATUS_ENTITIES, TRANSLATION_STATUS_TYPES } from "./entities"
import type { TranslationStatusEntity, TranslationStatusType } from "./entities"
import { translationStatuses } from "./measure"
import type { RecordTranslationStatus } from "./measure"
import { cachedMeasure } from "./summary-cache"

// Records measured per round: one query per part and one for the slugs
const BATCH = 200

/** The records of one kind a list measures at most; past it the counts say so (`truncated`). */
export const SUMMARY_SCAN_CAP = 20_000

export interface TranslationTypeCount {
  entity_type: TranslationStatusType
  total: number
  complete: number
  incomplete: number
  /** More records than the scan's cap: counts cover the newest `SUMMARY_SCAN_CAP` only. */
  truncated: boolean
}

export interface MissingTranslation extends RecordTranslationStatus {
  entity_type: TranslationStatusType
  /** The record's Turkish name or title. */
  label: string
}

export interface TranslationSummary {
  locale: string
  /** Every kind, or only the one asked for. */
  types: TranslationTypeCount[]
  truncated: boolean
  /** The incomplete records of the type asked for (every type: none asked), newest first. */
  records: MissingTranslation[]
  count: number
  offset: number
  limit: number
}

interface Named {
  id: string
  label: string
}

/** One round of a type's records, newest first, with its total. */
async function pageOf(
  container: MedusaContainer,
  type: TranslationStatusType,
  skip: number
): Promise<{ rows: Named[]; count: number }> {
  const spec: TranslationStatusEntity = TRANSLATION_STATUS_ENTITIES[type]
  const { data, metadata } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: spec.entity,
    fields: ["id", spec.label],
    filters: { ...spec.filters },
    pagination: { skip, take: BATCH, order: { created_at: "DESC" } },
  })
  const rows = (data as Record<string, unknown>[]).map((row) => ({
    id: row["id"] as string,
    label: typeof row[spec.label] === "string" ? (row[spec.label] as string) : "",
  }))
  return { rows, count: metadata?.count ?? rows.length }
}

/** A kind's records measured, round by round, the newest `SUMMARY_SCAN_CAP` at most. */
async function measureType(
  container: MedusaContainer,
  type: TranslationStatusType,
  locale: string
): Promise<{ total: number; missing: MissingTranslation[]; truncated: boolean }> {
  const missing: MissingTranslation[] = []
  let total = 0
  for (let skip = 0; ; skip += BATCH) {
    const { rows, count } = await pageOf(container, type, skip)
    const labels = new Map(rows.map((row) => [row.id, row.label]))
    const statuses = await translationStatuses(
      container,
      type,
      rows.map((row) => row.id),
      locale
    )
    total += statuses.length
    for (const status of statuses) {
      if (!status.complete) {
        missing.push({ ...status, entity_type: type, label: labels.get(status.id) ?? "" })
      }
    }
    const scanned = skip + BATCH
    if (rows.length < BATCH || scanned >= count) {
      return { total, missing, truncated: false }
    }
    if (scanned >= SUMMARY_SCAN_CAP) {
      return { total, missing, truncated: true }
    }
  }
}

/**
 * The panel's "Eksik çeviriler" (docs/24 §3 C6, §5 row 3): per kind, how
 * many records exist in the language and how many do not yet; and the
 * incomplete ones, a page of them. Only the kind asked for is measured
 * (every kind: none asked); each kind's measure is kept a minute
 * (`summary-cache`). The same measure as a record's badge, so the two agree.
 */
export async function translationSummary(
  container: MedusaContainer,
  locale: string,
  options: { entity_type?: TranslationStatusType; offset: number; limit: number }
): Promise<TranslationSummary> {
  const types: TranslationTypeCount[] = []
  const records: MissingTranslation[] = []
  const kinds = options.entity_type ? [options.entity_type] : TRANSLATION_STATUS_TYPES
  for (const type of kinds) {
    const { total, missing, truncated } = await cachedMeasure(locale, type, () =>
      measureType(container, type, locale)
    )
    types.push({
      entity_type: type,
      total,
      complete: total - missing.length,
      incomplete: missing.length,
      truncated,
    })
    records.push(...missing)
  }
  return {
    locale,
    types,
    truncated: types.some((type) => type.truncated),
    records: records.slice(options.offset, options.offset + options.limit),
    count: records.length,
    offset: options.offset,
    limit: options.limit,
  }
}
