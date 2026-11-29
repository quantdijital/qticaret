import type { MedusaContainer } from "@medusajs/framework/types"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import type { LayoutTextMap } from "../../lib/storefront/layout-texts"
import type { TranslationStatus } from "../../lib/translations/status"
import { layouts } from "./layout-row"

// The rows read here, not through `layout-texts.ts`: that one composes a workflow on
// the design's lock at load, and the looks' steps that read this are loaded by it
const layoutTextRows = (container: Pick<MedusaContainer, "resolve">) =>
  layouts(container).listStorefrontLayoutTexts({})

type Container = Pick<MedusaContainer, "resolve">

/**
 * The other languages' texts that travel with a design (adr/0089 Ek C5):
 * kept with a publication (`storefront_layout_revision.texts`) and a saved
 * look (`storefront_design.texts`), brought back with either. By language,
 * then as `LayoutTextMap`. Null: the design carried none (one kept before
 * texts were), and bringing it back leaves the languages' drafts alone.
 */
export type CarriedTexts = Record<string, LayoutTextMap> | null

const asMap = (value: unknown): LayoutTextMap =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as LayoutTextMap) : {}

/** Texts as stored in a revision or a look: by language, each a map. */
export function carriedTextsOf(value: unknown): CarriedTexts {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([locale, map]) => [locale, asMap(map)])
  )
}

/** Every language's draft texts now: what a saved look keeps with the draft. Null: none saved. */
export async function draftTextsNow(container: Container): Promise<CarriedTexts> {
  const rows = await layoutTextRows(container)
  return rows.length > 0
    ? Object.fromEntries(rows.map((row) => [row.locale, asMap(row.draft)]))
    : null
}

/** The texts a kept publication carried. */
export async function revisionTexts(container: Container, revision: number): Promise<CarriedTexts> {
  const [kept] = await layouts(container).listStorefrontLayoutRevisions(
    { revision },
    { select: ["texts"], take: 1 }
  )
  return carriedTextsOf(kept?.texts)
}

interface DraftBefore {
  id: string
  draft: LayoutTextMap
  translation_status: TranslationStatus
  updated_by: string | null
}

/**
 * The languages' drafts set to the texts a restored publication or an
 * applied look carried, approved (a
 * person brought back texts that were live or kept); a language it lacks
 * is left as it is. Nothing reaches shoppers until the design is published.
 * Undone, every row is as it was.
 */
export const replaceTextDraftsStep = createStep(
  "storefront-layout-replace-text-drafts",
  async (input: { texts: CarriedTexts; actor: string | null }, { container }) => {
    if (!input.texts) {
      return new StepResponse(undefined, { before: [] as DraftBefore[], made: [] as string[] })
    }
    const service = layouts(container)
    const rows = await layoutTextRows(container)
    const before: DraftBefore[] = []
    const made: string[] = []
    for (const [locale, draft] of Object.entries(input.texts)) {
      const row = rows.find((each) => each.locale === locale)
      const fields = { draft, translation_status: "approved" as const, updated_by: input.actor }
      if (row) {
        before.push({
          id: row.id,
          draft: asMap(row.draft),
          translation_status: row.translation_status,
          updated_by: row.updated_by,
        })
        await service.updateStorefrontLayoutTexts({ id: row.id, ...fields })
      } else {
        made.push((await service.createStorefrontLayoutTexts({ locale, ...fields })).id)
      }
    }
    return new StepResponse(undefined, { before, made })
  },
  async (undo, { container }) => {
    if (!undo) return
    const service = layouts(container)
    for (const row of undo.before) {
      await service.updateStorefrontLayoutTexts(row)
    }
    if (undo.made.length > 0) {
      await service.deleteStorefrontLayoutTexts(undo.made)
    }
  }
)
