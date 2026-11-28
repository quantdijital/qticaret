import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import { SEO_META_MODULE } from "../../../modules/seo-meta"
import type SeoMetaModuleService from "../../../modules/seo-meta/service"
import type { SeoMetaPlan } from "./plan-seo-meta"

interface Undo {
  /** Rows made, deleted in this order (a language row before its source). */
  created: string[]
  updated?: { id: string; previous: SeoMetaPlan["previous"] }
}

interface Written {
  /** The page's source (default language) row. */
  id: string
  /** A new source row, to be linked to its page. */
  created: boolean
}

/**
 * Updates the page's row or makes one; undoes either if a later step
 * fails. Another language's row hangs off the source row, made empty
 * first when the page has none (adr/0089); the source's fields are never
 * written then.
 */
export const writeSeoMetaStep = createStep(
  "seo-write-seo-meta",
  async (plan: SeoMetaPlan, { container }) => {
    const service = container.resolve<SeoMetaModuleService>(SEO_META_MODULE)
    if (plan.locale === CATALOG_LOCALE) {
      if (plan.id) {
        await service.updateSeoMetas({ id: plan.id, ...plan.set })
        const undo: Undo = { created: [], updated: { id: plan.id, previous: plan.previous } }
        return new StepResponse<Written, Undo>({ id: plan.id, created: false }, undo)
      }
      const created = await service.createSeoMetas({ entity_type: plan.entity_type, ...plan.set })
      return new StepResponse<Written, Undo>(
        { id: created.id, created: true },
        { created: [created.id] }
      )
    }

    const undo: Undo = { created: [] }
    let sourceId = plan.source_id
    const sourceCreated = !sourceId
    if (!sourceId) {
      sourceId = (await service.createSeoMetas({ entity_type: plan.entity_type })).id
      undo.created.push(sourceId)
    }
    if (plan.id) {
      await service.updateSeoMetas({ id: plan.id, ...plan.set })
      undo.updated = { id: plan.id, previous: plan.previous }
    } else {
      const row = await service.createSeoMetas({
        entity_type: plan.entity_type,
        locale: plan.locale,
        source_id: sourceId,
        ...plan.set,
      })
      undo.created.unshift(row.id)
    }
    return new StepResponse<Written, Undo>({ id: sourceId, created: sourceCreated }, undo)
  },
  async (undo, { container }) => {
    if (!undo) {
      return
    }
    const service = container.resolve<SeoMetaModuleService>(SEO_META_MODULE)
    if (undo.updated) {
      await service.updateSeoMetas({ id: undo.updated.id, ...undo.updated.previous })
    }
    for (const id of undo.created) {
      await service.deleteSeoMetas(id)
    }
  }
)
