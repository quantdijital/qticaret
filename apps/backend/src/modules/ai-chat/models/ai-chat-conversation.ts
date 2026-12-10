import { model } from "@medusajs/framework/utils"

/**
 * A staff member's conversation on the chat page (adr/0093 §5): theirs
 * alone, listed newest first by `updated_at`. Its title is the first
 * message's beginning, or what the person renamed it to. Deleted for good
 * (never soft-deleted): by the person, with their account, or a year
 * after it was last touched.
 */
export const AiChatConversation = model
  .define("ai_chat_conversation", {
    id: model.id({ prefix: "aichat" }).primaryKey(),
    /** The staff user it belongs to; every read and write is held to it. */
    user_id: model.text(),
    title: model.text(),
  })
  .indexes([{ on: ["user_id", "updated_at"], where: "deleted_at IS NULL" }])
