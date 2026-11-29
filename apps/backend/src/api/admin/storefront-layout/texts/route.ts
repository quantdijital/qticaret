import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { readStoredLayout } from "../../../../lib/storefront/layout"
import type { LayoutDocument } from "../../../../lib/storefront/layout"
import { layoutTextParts } from "../../../../lib/storefront/layout-texts"
import type { LayoutTextMap } from "../../../../lib/storefront/layout-texts"
import {
  layoutPagesComplete,
  layoutTextReports,
} from "../../../../lib/storefront/layout-texts-localize"
import { slotKey } from "../../../../lib/translations/slots"
import { translationLocaleOf } from "../../../../lib/translations/locales"
import { layoutRow } from "../../../../workflows/storefront/layout-row"
import {
  layoutTextRow,
  saveLayoutTextsWorkflow,
} from "../../../../workflows/storefront/layout-texts"
import type { AdminPostStorefrontLayoutTextsType } from "../validators"

const asMap = (value: unknown): LayoutTextMap =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as LayoutTextMap) : {}

/**
 * A language's texts of the design as the theme editor reads them: the
 * draft's texts (each part's slots with the default language's words as
 * the reference), the language's draft and live texts, and how far each
 * part and page is translated against the draft.
 */
async function adminTexts(req: AuthenticatedMedusaRequest, locale: string) {
  const [row, layout] = await Promise.all([layoutTextRow(req.scope, locale), layoutRow(req.scope)])
  const doc: LayoutDocument | null = layout ? readStoredLayout(layout.draft) : null
  const draft = asMap(row?.draft)
  const reports = doc ? layoutTextReports(doc, draft) : []
  return {
    locale,
    translation_status: row?.translation_status ?? null,
    published_at: row?.published_at ?? null,
    draft,
    published: asMap(row?.published),
    parts: doc
      ? layoutTextParts(doc)
          .filter((part) => part.slots.length > 0)
          .map((part) => ({
            key: part.key,
            group: part.group,
            page_id: part.page_id,
            type: part.type,
            slots: part.slots.map((slot) => ({
              key: slotKey(slot.path),
              kind: slot.kind,
              required: slot.required,
              source: slot.source,
            })),
          }))
      : [],
    reports,
    pages: layoutPagesComplete(reports),
  }
}

/** GET /admin/storefront-layout/texts?locale=en (adr/0089 Ek C5). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const locale = translationLocaleOf(req.query["locale"])
  res.json({ texts: await adminTexts(req, locale) })
}

/** POST /admin/storefront-layout/texts?locale=en: the language's texts saved whole, as a draft's save. */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostStorefrontLayoutTextsType>,
  res: MedusaResponse
): Promise<void> {
  const locale = translationLocaleOf(req.query["locale"])
  await saveLayoutTextsWorkflow(req.scope).run({
    input: {
      locale,
      texts: req.validatedBody.texts,
      actor: "human",
      status: req.validatedBody.translation_status,
      user_id: req.auth_context.actor_id,
    },
  })
  res.json({ texts: await adminTexts(req, locale) })
}
