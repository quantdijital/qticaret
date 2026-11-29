import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { ValidationError } from "../../../lib/errors"
import {
  assertTransition,
  requireActor,
  statusAfterWrite,
  translationLocaleOf,
} from "../../../lib/translations"
import type {
  TranslationActor,
  TranslationModel,
  TranslationStatus,
} from "../../../lib/translations"
import { translationTargetOf } from "../targets"
import { languageRowOf, methodOf, sourceRowOf, specOf } from "../target"
import type { Row } from "../target"

export interface WriteTranslationInput {
  model: TranslationModel
  /** The source (default language) row's id. */
  source_id: string
  locale: string
  /** Translated fields only; anything else is refused. */
  values: Record<string, unknown>
  /** Who writes: a person in the panel, or the AI (adr/0089 §4); no default. */
  actor: TranslationActor
  /** A state asked for; else the writer's (`statusAfterWrite`). */
  translation_status?: TranslationStatus | undefined
}

interface Written {
  id: string
  source_id: string
}

interface Undo {
  model: TranslationModel
  created?: string
  updated?: { id: string; previous: Record<string, unknown> }
}

/**
 * Writes a source's row in another language (adr/0089): makes it the
 * first time, from the source's structural columns and the cleaned
 * texts; else updates the texts sent. The source row is never written.
 * The review state follows the writer (K14): the AI never approves, a
 * person's save is approved unless they ask otherwise; a state change
 * without text is checked by `assertTransition`.
 */
export const writeTranslationStep = createStep(
  "translations-write-translation",
  async (input: WriteTranslationInput, { container }) => {
    const target = translationTargetOf(input.model)
    const locale = translationLocaleOf(input.locale)
    const actor = requireActor(input.actor)
    const source = await sourceRowOf(container, target, input.source_id)
    if (!source) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, target.unknown)
    }
    const spec = specOf(target, source)
    for (const field of Object.keys(input.values)) {
      if (!spec.fields.includes(field)) {
        throw new ValidationError("translation.field_not_translatable", { field })
      }
    }
    const row = await languageRowOf(container, target, source.id, locale)
    const hasText = Object.keys(input.values).length > 0
    let status: TranslationStatus
    if (hasText) {
      status = statusAfterWrite(actor, input.translation_status)
    } else {
      if (!row || !input.translation_status) {
        throw new ValidationError("translation.nothing_to_write", { field: "translation_status" })
      }
      assertTransition(
        row["translation_status"] as TranslationStatus,
        input.translation_status,
        actor
      )
      status = input.translation_status
    }
    const columns = hasText ? await target.prepare(container, input.values, { source, row }) : {}
    const set = { ...columns, translation_status: status }

    if (row) {
      const previous = Object.fromEntries(Object.keys(set).map((key) => [key, row[key] ?? null]))
      await methodOf(container, target, "update")({ id: row.id, ...set })
      return new StepResponse<Written, Undo>(
        { id: row.id, source_id: source.id },
        {
          model: input.model,
          updated: { id: row.id, previous },
        }
      )
    }
    const carried = Object.fromEntries(target.carry.map((key) => [key, source[key]]))
    const created = (await methodOf(
      container,
      target,
      "create"
    )({
      ...carried,
      ...set,
      locale,
      source_id: source.id,
    })) as Row
    return new StepResponse<Written, Undo>(
      { id: created.id, source_id: source.id },
      {
        model: input.model,
        created: created.id,
      }
    )
  },
  async (undo: Undo | undefined, { container }) => {
    if (!undo) {
      return
    }
    const target = translationTargetOf(undo.model)
    if (undo.updated) {
      await methodOf(container, target, "update")({ id: undo.updated.id, ...undo.updated.previous })
    }
    if (undo.created) {
      await methodOf(container, target, "delete")(undo.created)
    }
  }
)
