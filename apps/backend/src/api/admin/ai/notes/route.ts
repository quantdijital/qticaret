import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { NOTE_LIMITS } from "../../../../lib/ai/notes/limits"
import { NOTE_SUGGESTIONS_ON } from "../../../../lib/ai/notes/suggestion"
import { AI_CHAT_MODULE } from "../../../../modules/ai-chat"
import type AiChatModuleService from "../../../../modules/ai-chat/service"
import { addShopNoteWorkflow } from "../../../../workflows/ai/shop-notes"
import type { AdminPostShopNoteType } from "./validators"
import { editorNames, noteView } from "./view"

/**
 * GET /admin/ai/notes (adr/0093 Ek 2026-12-06): the shop's notes, the
 * oldest first, with the limits the server holds. Every role that uses
 * the assistant reads them: it sees what the assistant is told.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const rows = await req.scope.resolve<AiChatModuleService>(AI_CHAT_MODULE).listNotes()
  const names = await editorNames(req.scope, rows)
  res.json({ notes: rows.map((row) => noteView(row, names)), limits: NOTE_LIMITS })
}

/** POST /admin/ai/notes: a note added; the owner's and admins' (`permission-rules.ts`). */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostShopNoteType>,
  res: MedusaResponse
): Promise<void> {
  const { result } = await addShopNoteWorkflow(req.scope).run({
    input: {
      text: req.validatedBody.text,
      // "assistant" only once the chat offers notes: until then no note came from it
      source: NOTE_SUGGESTIONS_ON ? req.validatedBody.source : "person",
      user_id: req.auth_context.actor_id,
    },
  })
  const names = await editorNames(req.scope, [result])
  res.status(201).json({ note: noteView(result, names) })
}
