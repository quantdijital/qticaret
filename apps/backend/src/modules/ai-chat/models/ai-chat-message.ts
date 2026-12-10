import { model } from "@medusajs/framework/utils"

/**
 * One message of a chat conversation (adr/0093 §5). `blocks` is what the
 * panel draws (text, tables, charts, screens), built by the server.
 * `model_context` is what the model is given of it on a later turn: the
 * plain text and a one-line summary of each table or chart shown, with
 * customers under their aliases; never raw personal data. `suggestions`
 * is a reply's follow-up questions, each through the gate. Deleted with
 * its conversation.
 */
export const AiChatMessage = model
  .define("ai_chat_message", {
    id: model.id({ prefix: "aimsg" }).primaryKey(),
    conversation_id: model.text(),
    role: model.enum(["user", "assistant"]),
    blocks: model.json(),
    model_context: model.json().nullable(),
    // The follow-up questions offered under a reply (adr/0093 Ek 2026-12-03): model text, gated
    suggestions: model.json().nullable(),
  })
  .indexes([{ on: ["conversation_id", "created_at"], where: "deleted_at IS NULL" }])
