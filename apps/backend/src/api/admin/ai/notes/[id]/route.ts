import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { NOTE_ERRORS } from "../../../../../lib/ai/notes/limits"
import {
  removeShopNoteWorkflow,
  updateShopNoteWorkflow,
} from "../../../../../workflows/ai/shop-notes"
import { SHOP_NOTE_ID } from "../validators"
import type { AdminUpdateShopNoteType } from "../validators"
import { editorNames, noteView } from "../view"

/** The id in the path when it reads as one of ours; anything else is no note. */
function idOf(req: AuthenticatedMedusaRequest): string {
  const id = req.params["id"] ?? ""
  if (!SHOP_NOTE_ID.test(id)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, NOTE_ERRORS.notFound)
  }
  return id
}

/** POST /admin/ai/notes/:id (adr/0093 Ek 2026-12-06): a note's text changed. */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminUpdateShopNoteType>,
  res: MedusaResponse
): Promise<void> {
  const { result } = await updateShopNoteWorkflow(req.scope).run({
    input: { id: idOf(req), text: req.validatedBody.text, user_id: req.auth_context.actor_id },
  })
  const names = await editorNames(req.scope, [result])
  res.json({ note: noteView(result, names) })
}

/** DELETE /admin/ai/notes/:id: a note deleted for good. */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { result } = await removeShopNoteWorkflow(req.scope).run({ input: { id: idOf(req) } })
  res.json({ id: result.id, object: "ai_shop_note", deleted: true })
}
