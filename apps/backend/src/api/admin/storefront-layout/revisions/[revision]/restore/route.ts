import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { MAX_REVISION } from "../../../../../../lib/storefront/designs/limits"
import { replaceDraftWorkflow } from "../../../../../../workflows/storefront/draft-replace"
import { draftSource } from "../../../../../../workflows/storefront/layout"
import { revisionTexts } from "../../../../../../workflows/storefront/layout-texts-carry"
import { ownsLooks } from "../../../owns-looks"
import { adminLayout } from "../../../read"
import type { AdminPostStorefrontLayoutRestoreType } from "../../../validators"

/**
 * POST /admin/storefront-layout/revisions/:revision/restore (adr/0049): an
 * earlier publication back into the draft, checked again (a record it
 * named may be gone); publishing it is a step of its own. The menu set it
 * put live comes too unless `menus` is false (adr/0063 §3). The draft it
 * replaces is kept first as an automatic save (adr/0064 Ek 2026-11-17).
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostStorefrontLayoutRestoreType>,
  res: MedusaResponse
): Promise<void> {
  const revision = Number(req.params["revision"])
  if (!Number.isInteger(revision) || revision < 1 || revision > MAX_REVISION) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "storefront_layout.revision_unknown")
  }
  const source = await draftSource(req.scope, revision, req.validatedBody.menus)
  const { result } = await replaceDraftWorkflow(req.scope).run({
    input: {
      source: source.document,
      text_at: source.text_at,
      // Its other languages' texts with it (adr/0089 Ek C5)
      texts: await revisionTexts(req.scope, revision),
      actor: req.auth_context.actor_id,
      reason: "restore",
      evict: await ownsLooks(req),
    },
  })
  res.json({
    layout: await adminLayout(req.scope),
    auto_saved: result.auto_saved,
    dropped_pages: result.dropped_pages,
  })
}
