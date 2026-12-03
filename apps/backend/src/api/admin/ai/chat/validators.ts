import { z } from "@medusajs/framework/zod"

/** The longest message a person may send in one turn (adr/0093 §6). */
export const CHAT_MESSAGE_MAX = 4_000
export const CHAT_TITLE_MAX = 120
export const CHAT_PAGE_MAX = 100

/** A conversation's id as the module makes it (`aichat_` and a ULID). */
export const CHAT_CONVERSATION_ID = /^aichat_[0-9A-Za-z]{20,40}$/

/**
 * `POST /admin/ai/chat/turns` (adr/0093): the conversation's id and the
 * new message, nothing more. Strict: a history, a block, a tool result
 * or a role sent along is refused, never read; the conversation is the
 * server's.
 */
export const AdminPostChatTurn = z
  .object({
    conversation_id: z.string().regex(CHAT_CONVERSATION_ID).nullish(),
    message: z.string().trim().min(1).max(CHAT_MESSAGE_MAX),
    service: z.string().max(50).nullish(),
    locale: z.enum(["tr", "en"]).optional(),
    // The panel's id for one message sent, the same when it is sent again (Ek 2026-12-03):
    // a repeat is not run twice (`lib/ai/chat/turn-claim.ts`); left out by older panels
    turn_id: z.uuid().optional(),
  })
  .strict()
export type AdminPostChatTurnType = z.infer<typeof AdminPostChatTurn>

/** `GET /admin/ai/chat/conversations?limit=&offset=`: the person's own, newest first. */
export const AdminGetChatConversations = z
  .object({
    limit: z.coerce.number().int().min(1).max(CHAT_PAGE_MAX).default(30),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
export type AdminGetChatConversationsType = z.infer<typeof AdminGetChatConversations>

/** `PATCH /admin/ai/chat/conversations/:id`: a new title, one line. */
export const AdminPatchChatConversation = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(CHAT_TITLE_MAX)
      .regex(/^[^\p{Cc}\p{Zl}\p{Zp}]*$/u),
  })
  .strict()
export type AdminPatchChatConversationType = z.infer<typeof AdminPatchChatConversation>
