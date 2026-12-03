import { model } from "@medusajs/framework/utils"

/**
 * An action the chat prepared for its person to approve (adr/0093 Ek
 * 2026-12-04). `payload` is what runs on "Onayla", normalized by the
 * server and never changed after the card; `preview` is what the card
 * shows, built by the server from the shop's data. `status` moves
 * proposed → confirmed → done | failed, or proposed → cancelled; a done
 * one may go undoing → undone. A planned one goes proposed → scheduled →
 * confirmed (the minute job, or "Şimdi uygula") or scheduled → cancelled. One click claims it (a single statement),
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
    /**
     * adr/0093 Ek "Planlı eylemler": when an approved action runs (null:
     * on its click), when its undo runs by itself (null: none), when it
     * ran, and when its person was reminded before a wide change. Times
     * only, nobody's personal data.
     */
    run_at: model.dateTime().nullable(),
    revert_at: model.dateTime().nullable(),
    ran_at: model.dateTime().nullable(),
    reminded_at: model.dateTime().nullable(),
    /** When its person approved it (now or for later): the planned list shows only those. */
    approved_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["conversation_id"], where: "deleted_at IS NULL" },
    { on: ["message_id"], where: "deleted_at IS NULL" },
    { on: ["user_id", "created_at"], where: "deleted_at IS NULL" },
    { on: ["status", "run_at"], where: "deleted_at IS NULL" },
    { on: ["status", "revert_at"], where: "deleted_at IS NULL" },
  ])
