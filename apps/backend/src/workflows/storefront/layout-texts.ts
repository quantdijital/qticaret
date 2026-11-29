import type { MedusaContainer } from "@medusajs/framework/types"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import { ValidationError } from "../../lib/errors"
import { readStoredLayout } from "../../lib/storefront/layout"
import type { LayoutDocument } from "../../lib/storefront/layout"
import type { LayoutTextMap } from "../../lib/storefront/layout-texts"
import { checkedLayoutTexts, prunedLayoutTexts } from "../../lib/storefront/layout-texts-check"
import { isPublishedStatus, requireActor, statusAfterWrite } from "../../lib/translations/status"
import type { TranslationActor, TranslationStatus } from "../../lib/translations/status"
import { LAYOUT_LOCK } from "./layout"
import { layoutRow, layouts } from "./layout-row"

type Container = Pick<MedusaContainer, "resolve">

/** A language's texts of the design (`storefront_layout_text`). */
export interface LayoutTextRow {
  id: string
  locale: string
  draft: unknown
  published: unknown
  published_at: Date | null
  translation_status: TranslationStatus
  updated_by: string | null
}

const asMap = (value: unknown): LayoutTextMap =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as LayoutTextMap) : {}

/** Every language's texts row; the default language has none. */
export async function layoutTextRows(container: Container): Promise<LayoutTextRow[]> {
  return layouts(container).listStorefrontLayoutTexts({})
}

/** One language's row, if it was ever saved. */
export async function layoutTextRow(
  container: Container,
  locale: string
): Promise<LayoutTextRow | null> {
  const [row] = await layouts(container).listStorefrontLayoutTexts({ locale }, { take: 1 })
  return (row as unknown as LayoutTextRow | undefined) ?? null
}

/** The texts that went live in `locale` (empty: none, the design not in that language yet). */
export async function publishedLayoutTexts(
  container: Container,
  locale: string
): Promise<LayoutTextMap> {
  const [row] = await layouts(container).listStorefrontLayoutTexts(
    { locale },
    { select: ["published"], take: 1 }
  )
  return asMap(row?.published)
}

export interface SaveLayoutTextsInput {
  locale: string
  texts: unknown
  /** A person in the panel or the AI (adr/0089 §4): never defaulted. */
  actor: TranslationActor
  /** Keep it a draft or send it for review; a person's save is approved otherwise. */
  status?: TranslationStatus | undefined
  user_id: string | null
}

interface TextsUndo {
  made: string | null
  before: LayoutTextRow | null
}

/**
 * Writes a language's draft texts, checked against the design's draft;
 * undone, the row is as it was. The default language is the design itself.
 */
const writeTextsStep = createStep(
  "storefront-layout-write-texts",
  async (input: SaveLayoutTextsInput, { container }) => {
    const actor = requireActor(input.actor)
    const row = await layoutRow(container)
    if (!row) {
      throw new ValidationError("storefront_layout.nothing_to_publish", { field: "texts" })
    }
    const draft = checkedLayoutTexts(readStoredLayout(row.draft), input.texts)
    const status = statusAfterWrite(actor, input.status)
    const service = layouts(container)
    const before = await layoutTextRow(container, input.locale)
    const fields = { draft, translation_status: status, updated_by: input.user_id }
    const undo: TextsUndo = { made: null, before }
    if (before) {
      await service.updateStorefrontLayoutTexts({ id: before.id, ...fields })
    } else {
      undo.made = (
        await service.createStorefrontLayoutTexts({ locale: input.locale, ...fields })
      ).id
    }
    return new StepResponse({ draft, status }, undo)
  },
  async (undo, { container }) => {
    if (!undo) return
    const service = layouts(container)
    if (undo.made) {
      await service.deleteStorefrontLayoutTexts(undo.made)
    } else if (undo.before) {
      const { id, draft, translation_status, updated_by } = undo.before
      await service.updateStorefrontLayoutTexts({
        id,
        draft: asMap(draft),
        translation_status,
        updated_by,
      })
    }
  }
)

/**
 * Saves a language's texts of the design (adr/0089 Ek C5) under the
 * design's lock: nothing reaches shoppers until the design is published.
 */
export const saveLayoutTextsWorkflow = createWorkflow(
  "storefront-layout-save-texts",
  (input: SaveLayoutTextsInput) => {
    acquireLockStep(LAYOUT_LOCK)
    const saved = writeTextsStep(input)
    releaseLockStep({ key: LAYOUT_LOCK.key })
    return new WorkflowResponse(saved)
  }
)

/**
 * The languages' texts go live with the design (adr/0089 Ek C5): an
 * approved row's draft, pruned to the published sections; a row not
 * approved keeps what was live, pruned the same way (a section gone takes
 * its texts with it). The revision keeps them all. Undone, every row is
 * as it was (the revision goes with the publication's own undo).
 */
export const publishTextsStep = createStep(
  "storefront-layout-publish-texts",
  async (
    {
      draft,
      revision,
      published_at,
    }: { draft: LayoutDocument; revision: number; published_at: Date },
    { container }
  ) => {
    const service = layouts(container)
    const rows = await layoutTextRows(container)
    const live: Record<string, LayoutTextMap> = {}
    for (const row of rows) {
      const approved = isPublishedStatus(row.translation_status)
      const texts = prunedLayoutTexts(draft, asMap(approved ? row.draft : row.published))
      live[row.locale] = texts
      await service.updateStorefrontLayoutTexts({
        id: row.id,
        published: texts,
        published_at: approved ? published_at : row.published_at,
      })
    }
    if (rows.length > 0) {
      const [made] = await service.listStorefrontLayoutRevisions({ revision }, { take: 1 })
      if (made) {
        await service.updateStorefrontLayoutRevisions({ id: made.id, texts: live })
      }
    }
    return new StepResponse(
      Object.keys(live),
      rows.map(({ id, published, published_at: at }) => ({ id, published, published_at: at }))
    )
  },
  async (before, { container }) => {
    if (!before) return
    const service = layouts(container)
    for (const row of before) {
      await service.updateStorefrontLayoutTexts({
        id: row.id,
        published: (row.published as Record<string, unknown> | null) ?? null,
        published_at: row.published_at,
      })
    }
  }
)
