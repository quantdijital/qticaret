import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { TranslationCompleteness } from "../../../lib/translations"
import { REGISTRY_TYPES, pathsByLocale } from "../../seo/locale-slugs/records"
import { TRANSLATION_STATUS_ENTITIES } from "./entities"
import type { TranslationStatusEntity, TranslationStatusType } from "./entities"

/** The slug's name among a record's missing fields. */
export const SLUG_FIELD = "slug"

/**
 * A record's translation into one language as the panel shows it (docs/24
 * §3 C6): its required fields over every part, the slug counted as one,
 * what is still missing, and whether the page exists in the language.
 */
export interface RecordTranslationStatus {
  id: string
  required: number
  translated: number
  missing: string[]
  has_path: boolean
  complete: boolean
}

/**
 * One record's status from its parts and its slug (adr/0089 §3, §5): a
 * page needs every part complete (required fields there, row approved)
 * and a URL in the language; the slug is one more required field.
 */
export function combineTranslationStatus(
  id: string,
  parts: readonly TranslationCompleteness[],
  hasPath: boolean
): RecordTranslationStatus {
  const missing = [...new Set(parts.flatMap((part) => part.missing))]
  return {
    id,
    required: parts.reduce((sum, part) => sum + part.required, 0) + 1,
    translated: parts.reduce((sum, part) => sum + part.translated, 0) + (hasPath ? 1 : 0),
    missing: hasPath ? missing : [...missing, SLUG_FIELD],
    has_path: hasPath,
    complete: hasPath && parts.every((part) => part.complete),
  }
}

type Container = MedusaContainer

/** The status of these records (unknown ones left out), in the order asked. */
export async function translationStatuses(
  container: Container,
  type: TranslationStatusType,
  ids: readonly string[],
  locale: string
): Promise<RecordTranslationStatus[]> {
  const spec: TranslationStatusEntity = TRANSLATION_STATUS_ENTITIES[type]
  if (ids.length === 0) {
    return []
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: spec.entity,
    fields: ["id"],
    filters: { ...spec.filters, id: [...ids] },
  })
  const known = new Set((data as { id: string }[]).map((row) => row.id))
  const found = ids.filter((id) => known.has(id))
  if (found.length === 0) {
    return []
  }
  const measured = await Promise.all(spec.parts.map((part) => part(container, found, locale)))
  const entityType = REGISTRY_TYPES[type]
  const paths = await pathsByLocale(
    container,
    found.map((id) => ({ entity_type: entityType, entity_id: id })),
    [locale]
  )
  return found.map((id) =>
    combineTranslationStatus(
      id,
      measured.map((part) => part.get(id)).filter((part) => part !== undefined),
      paths.get(`${entityType}|${id}`)?.[locale] !== undefined
    )
  )
}
