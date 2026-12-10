import type { MedusaContainer } from "@medusajs/framework/types"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { publicUploadUrl } from "../../files/public-upload"
import { ConflictError, ValidationError } from "../../../lib/errors"
import { refuseSvgImages } from "../../../lib/media/svg-use"
import { seoTextHash } from "../../../lib/seo"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import {
  isTranslatedField,
  requireActor,
  statusAfterWrite,
  translationLocaleOf,
} from "../../../lib/translations"
import type { TranslationActor, TranslationStatus } from "../../../lib/translations"
import type { SeoEntityType, SeoValues } from "../entities"
import { countSameSeoText, pageSeoRows } from "./seo-meta-rows"
import type { StoredSeoMeta } from "./seo-meta-rows"

interface UpsertSeoMetaBase {
  entity_type: SeoEntityType
  entity_id: string
  /** Fields left out (or undefined) keep their values; null clears one. */
  values: { [K in keyof SeoValues]?: SeoValues[K] | undefined }
  /** The state asked for a language row (adr/0089 §4). */
  translation_status?: TranslationStatus
  /**
   * Each named field must hold this value as the page's lock is held (null:
   * empty), else nothing is written (`seo.changed_meanwhile`): a write
   * meant only for an empty field, or an undo only for its own text, never
   * overwrites a hand's save in between (PR #701 security review D3).
   */
  expected?: Partial<Record<"seo_title" | "seo_description", string | null>>
}

const blank = (value: string | null | undefined): boolean =>
  value === null || value === undefined || value.trim() === ""

/** Whether the stored row still holds what the caller expects. */
export function holdsExpected(
  stored: Partial<Pick<SeoValues, "seo_title" | "seo_description">> | null,
  expected: UpsertSeoMetaBase["expected"]
): boolean {
  return Object.entries(expected ?? {}).every(([field, want]) => {
    const now = stored?.[field as "seo_title" | "seo_description"] ?? null
    return want === null ? blank(now) : now === want
  })
}

/**
 * The language written (adr/0089): none (or the default) is the source
 * row, as before. Another language writes its sibling row only, never
 * the source's fields, and must say who writes it: no default, so an AI
 * path cannot approve by forgetting `actor: "ai"` (K14).
 */
export type UpsertSeoMetaInput =
  | (UpsertSeoMetaBase & { locale?: typeof CATALOG_LOCALE; actor?: TranslationActor })
  | (UpsertSeoMetaBase & { locale: string; actor: TranslationActor })

type Stored = StoredSeoMeta

export interface SeoMetaPlan {
  entity_type: SeoEntityType
  entity_id: string
  locale: string
  /** The row to update; null: one is made (and, for the source, linked). */
  id: string | null
  /**
   * Another language's write: the source row it hangs off; null makes an
   * empty one first, which reads like none (the templates apply).
   */
  source_id: string | null
  set: Partial<Stored>
  previous: Partial<Stored>
  /** Other pages of the same type and language with the same title or description (a warning, not a refusal). */
  duplicates: { seo_title: number; seo_description: number }
}

const EMPTY: SeoValues = {
  seo_title: null,
  seo_description: null,
  focus_keyword: null,
  canonical_override: null,
  robots_override: null,
  og_image_override: null,
  og_image_alt: null,
}

/**
 * The OG image must be one of the shop's own uploads, never a job's
 * private result (adr/0015), and no SVG: share cards take none, and SVG
 * is the shop's logos' and site icon's alone (`lib/media/svg-use.ts`).
 */
async function assertOwnFile(container: MedusaContainer, fileId: string): Promise<void> {
  const url = await publicUploadUrl(container, fileId)
  if (url === null) {
    throw new ValidationError("seo.og_image_unknown", { field: "og_image_override" })
  }
  await refuseSvgImages(container, [url], "og_image_override")
}

/** Another language carries the translated fields only: canonical, robots and the image stay on the source. */
function assertTranslatedFields(changed: Partial<SeoValues>): void {
  const other = Object.keys(changed).find((field) => !isTranslatedField("seo_meta", field))
  if (other) {
    throw new ValidationError("translation.field_not_translatable", { field: other })
  }
}

/** Checks a page's SEO save and works out what to write; writes nothing. */
export const planSeoMetaStep = createStep(
  "seo-plan-seo-meta",
  async (input: UpsertSeoMetaInput, { container }) => {
    const locale =
      input.locale === undefined || input.locale === CATALOG_LOCALE
        ? CATALOG_LOCALE
        : translationLocaleOf(input.locale)
    const translated = locale !== CATALOG_LOCALE
    // Only the fields the body names change (absent keeps, null clears)
    const changed = Object.fromEntries(
      Object.entries(input.values).filter(([, value]) => value !== undefined)
    ) as Partial<SeoValues>
    if (translated) {
      assertTranslatedFields(changed)
    }
    const { source, row: stored } = await pageSeoRows(
      container,
      input.entity_type,
      input.entity_id,
      locale
    )
    // Read under the page's lock (the workflow takes it first): a save in between is seen
    if (!holdsExpected(stored, input.expected)) {
      throw new ConflictError("seo.changed_meanwhile")
    }
    if (changed.og_image_override) {
      await assertOwnFile(container, changed.og_image_override)
    }
    const merged = { ...EMPTY, ...(stored ?? {}), ...changed }
    const hashes = {
      title_hash: seoTextHash(merged.seo_title),
      description_hash: seoTextHash(merged.seo_description),
    }
    const set: Partial<Stored> = {
      ...changed,
      ...hashes,
      ...(translated
        ? {
            translation_status: statusAfterWrite(
              requireActor(input.actor),
              input.translation_status
            ),
          }
        : {}),
    }
    const previous: Partial<Stored> = stored
      ? Object.fromEntries(
          Object.keys(set).map((key) => [key, stored[key as keyof Stored] ?? null])
        )
      : {}
    const ownId = stored?.id ?? null
    const same = (field: "title_hash" | "description_hash") =>
      countSameSeoText(container, input.entity_type, locale, field, hashes[field], ownId)
    const plan: SeoMetaPlan = {
      entity_type: input.entity_type,
      entity_id: input.entity_id,
      locale,
      id: ownId,
      source_id: translated ? (source?.id ?? null) : null,
      set,
      previous,
      duplicates: {
        seo_title: await same("title_hash"),
        seo_description: await same("description_hash"),
      },
    }
    return new StepResponse(plan)
  }
)
