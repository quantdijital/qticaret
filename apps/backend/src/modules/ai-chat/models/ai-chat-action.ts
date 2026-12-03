import { model } from "@medusajs/framework/utils"

/**
 * An action the chat prepared for its person to approve (adr/0093 Ek
 * 2026-12-04). `payload` is what runs on "Onayla", normalized by the
 * server and never changed after the card; `preview` is what the card
 * shows, built by the server from the shop's data. `status` moves
 * proposed → confirmed → done | failed, or proposed → cancelled; a done
 * one may go undoing → undone. One click claims it (a single statement),
 * so it runs once. Shop data only, no customer's personal data; deleted
 * with its conversation (and so with the person's account or after a
 * year).
 */
export const AiChatAction = model
  .define("ai_chat_action", {
    id: model.id({ prefix: "aiact" }).primaryKey(),
    /** The staff user who asked; only they may see, confirm, cancel or undo it. */
    user_id: model.text(),
    conversation_id: model.text(),
    /** The reply that carries its card. */
    message_id: model.text(),
    kind: model.text(),
    /** The language its card is written in (`tr` | `en`). */
    locale: model.text(),
    payload: model.json(),
    preview: model.json(),
    status: model.text(),
    /** What running (and undoing) it did, and what its undo needs. */
    result: model.json().nullable(),
    /** A server message key when it failed. */
    error_code: model.text().nullable(),
    expires_at: model.dateTime(),
    undo_until: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["conversation_id"], where: "deleted_at IS NULL" },
    { on: ["message_id"], where: "deleted_at IS NULL" },
    { on: ["user_id", "created_at"], where: "deleted_at IS NULL" },
  ])
