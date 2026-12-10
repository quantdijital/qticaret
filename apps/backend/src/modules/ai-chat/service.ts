import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  generateEntityId,
} from "@medusajs/framework/utils"
import type { ActionRow } from "../../lib/ai/chat/actions/block"
import { ConflictError } from "../../lib/errors"
import { ACTION_COLUMNS, insertAction, managerOf } from "./actions-store"
import type { NewAction } from "./actions-store"
import { AiChatNotesStore } from "./notes-store"
import { KEPT_ACTION } from "./schedule-store"

export interface ChatConversationRow {
  id: string
  user_id: string
  title: string
  created_at: Date
  updated_at: Date
}

export interface ChatMessageRow {
  id: string
  conversation_id: string
  role: "user" | "assistant"
  blocks: unknown
  model_context: unknown
  /** The follow-up questions offered under a reply (adr/0093 Ek 2026-12-03); null when none. */
  suggestions: unknown
  created_at: Date
}

/** A message as it is kept: what the panel draws and what the model is given of it later. */
export interface ChatMessageInput {
  blocks: unknown
  model_context: unknown
  /** A reply's follow-up questions; empty or left out, none is kept. */
  suggestions?: readonly string[] | undefined
}

export interface AppendTurnInput {
  user_id: string
  /** The conversation to go on with; null opens one under `title`. */
  conversation_id: string | null
  title: string
  user: ChatMessageInput
  assistant: ChatMessageInput
  /** The actions the reply proposes (adr/0093 Ek 2026-12-04), kept with it. */
  actions?: readonly NewAction[] | undefined
}

export interface AppendedTurn {
  conversation: ChatConversationRow
  user_message: ChatMessageRow
  message: ChatMessageRow
  /** Whether this turn opened the conversation. */
  created: boolean
}

const CONVERSATION_COLUMNS = "id, user_id, title, created_at, updated_at"
const MESSAGE_COLUMNS = "id, conversation_id, role, blocks, model_context, suggestions, created_at"

/**
 * The chat page's conversations (adr/0093 §5). Every method that reads
 * or writes one takes the asker's id and matches it in the statement
 * itself, so a conversation is never reached by its id alone. Rows are
 * deleted for good; nothing here is soft-deleted.
 */
class AiChatModuleService extends AiChatNotesStore {
  /** The person's conversations, the latest touched first. */
  @InjectManager()
  async listFor(
    userId: string,
    page: { limit: number; offset: number },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ conversations: ChatConversationRow[]; count: number }> {
    const manager = managerOf(sharedContext)
    const conversations = await manager.execute<ChatConversationRow[]>(
      `SELECT ${CONVERSATION_COLUMNS} FROM ai_chat_conversation
        WHERE user_id = ? AND deleted_at IS NULL
        ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`,
      [userId, page.limit, page.offset]
    )
    const [total] = await manager.execute<{ count: number }[]>(
      `SELECT count(*)::integer AS count FROM ai_chat_conversation
        WHERE user_id = ? AND deleted_at IS NULL`,
      [userId]
    )
    return { conversations, count: total?.count ?? 0 }
  }

  /** The person's own conversation; null when it is another's or none. */
  @InjectManager()
  async findFor(
    userId: string,
    id: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ChatConversationRow | null> {
    const [row] = await managerOf(sharedContext).execute<ChatConversationRow[]>(
      `SELECT ${CONVERSATION_COLUMNS} FROM ai_chat_conversation
        WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
      [id, userId]
    )
    return row ?? null
  }

  /** A conversation's messages in the order they were said; the last `limit` of them. */
  @InjectManager()
  async messagesOf(
    conversationId: string,
    limit: number,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ChatMessageRow[]> {
    const rows = await managerOf(sharedContext).execute<ChatMessageRow[]>(
      `SELECT ${MESSAGE_COLUMNS} FROM ai_chat_message
        WHERE conversation_id = ? AND deleted_at IS NULL
        ORDER BY created_at DESC, id DESC LIMIT ?`,
      [conversationId, limit]
    )
    return rows.reverse()
  }

  @InjectManager()
  async countMessages(
    conversationId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<number> {
    const [row] = await managerOf(sharedContext).execute<{ count: number }[]>(
      `SELECT count(*)::integer AS count FROM ai_chat_message
        WHERE conversation_id = ? AND deleted_at IS NULL`,
      [conversationId]
    )
    return row?.count ?? 0
  }

  /**
   * Keeps one turn: the person's message and the reply, in one
   * transaction, opening the conversation when it names none. A
   * conversation that is not the person's is not written to: null.
   */
  @InjectTransactionManager()
  async appendTurn(
    input: AppendTurnInput,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<AppendedTurn | null> {
    const manager = managerOf(sharedContext)
    const now = new Date()
    let conversation: ChatConversationRow | undefined
    const created = input.conversation_id === null
    if (input.conversation_id === null) {
      ;[conversation] = await manager.execute<ChatConversationRow[]>(
        `INSERT INTO ai_chat_conversation (id, user_id, title, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?) RETURNING ${CONVERSATION_COLUMNS}`,
        [generateEntityId(undefined, "aichat"), input.user_id, input.title, now, now]
      )
    } else {
      ;[conversation] = await manager.execute<ChatConversationRow[]>(
        `UPDATE ai_chat_conversation SET updated_at = ?
          WHERE id = ? AND user_id = ? AND deleted_at IS NULL RETURNING ${CONVERSATION_COLUMNS}`,
        [now, input.conversation_id, input.user_id]
      )
    }
    if (conversation === undefined) {
      return null
    }
    const insert = async (role: "user" | "assistant", message: ChatMessageInput, at: Date) => {
      const [row] = await manager.execute<ChatMessageRow[]>(
        `INSERT INTO ai_chat_message
           (id, conversation_id, role, blocks, model_context, suggestions, created_at, updated_at)
         VALUES (?, ?, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?, ?) RETURNING ${MESSAGE_COLUMNS}`,
        [
          generateEntityId(undefined, "aimsg"),
          conversation.id,
          role,
          JSON.stringify(message.blocks),
          message.model_context === null ? null : JSON.stringify(message.model_context),
          message.suggestions === undefined || message.suggestions.length === 0
            ? null
            : JSON.stringify(message.suggestions),
          at,
          at,
        ]
      )
      if (row === undefined) {
        throw new Error("ai_chat_message was not written")
      }
      return row
    }
    // A millisecond apart, so the reply always reads after the message it answers
    const userMessage = await insert("user", input.user, now)
    const message = await insert("assistant", input.assistant, new Date(now.getTime() + 1))
    const owner = {
      user_id: input.user_id,
      conversation_id: conversation.id,
      message_id: message.id,
    }
    for (const action of input.actions ?? []) {
      await insertAction(manager, owner, action, now)
    }
    return { conversation, user_message: userMessage, message, created }
  }

  /** Takes a kept turn back: its two messages, and the conversation it opened. */
  @InjectTransactionManager()
  async dropTurn(
    turn: { conversation_id: string; message_ids: string[]; created: boolean },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    const manager = managerOf(sharedContext)
    for (const id of turn.message_ids) {
      await manager.execute(`DELETE FROM ai_chat_action WHERE message_id = ?`, [id])
      await manager.execute(`DELETE FROM ai_chat_message WHERE id = ? AND conversation_id = ?`, [
        id,
        turn.conversation_id,
      ])
    }
    if (turn.created) {
      await manager.execute(`DELETE FROM ai_chat_conversation WHERE id = ?`, [turn.conversation_id])
    }
  }

  /** The person's own conversation renamed; null when it is another's or none. */
  @InjectTransactionManager()
  async rename(
    userId: string,
    id: string,
    title: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ChatConversationRow | null> {
    // `updated_at` is left as it is: a rename does not move the conversation up the list
    const [row] = await managerOf(sharedContext).execute<ChatConversationRow[]>(
      `UPDATE ai_chat_conversation SET title = ?
        WHERE id = ? AND user_id = ? AND deleted_at IS NULL RETURNING ${CONVERSATION_COLUMNS}`,
      [title, id, userId]
    )
    return row ?? null
  }

  /** The person's own conversation and its messages, deleted for good; false when not theirs. */
  @InjectTransactionManager()
  async remove(
    userId: string,
    id: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<boolean> {
    const manager = managerOf(sharedContext)
    // A plan still ahead, or a run in flight, keeps its conversation (PR #697 review C1, Y1):
    // cancelled or finished first. Locked, so the row cannot move between the check and the delete
    const pending = await manager.execute<{ id: string }[]>(
      `SELECT id FROM ai_chat_action
        WHERE conversation_id = ? AND user_id = ? AND deleted_at IS NULL AND ${KEPT_ACTION}
        LIMIT 1 FOR UPDATE`,
      [id, userId]
    )
    if (pending.length > 0) {
      throw new ConflictError("ai.chat_conversation_has_plans")
    }
    const rows = await manager.execute<{ id: string }[]>(
      `DELETE FROM ai_chat_conversation WHERE id = ? AND user_id = ? RETURNING id`,
      [id, userId]
    )
    if (rows.length === 0) {
      return false
    }
    await manager.execute(`DELETE FROM ai_chat_message WHERE conversation_id = ?`, [id])
    // An approval that slipped in after the check keeps its row: cut from its
    // conversation it still runs, and its return is still made (review Y1)
    await manager.execute(
      `DELETE FROM ai_chat_action WHERE conversation_id = ? AND NOT ${KEPT_ACTION}`,
      [id]
    )
    return true
  }

  /**
   * A staff member left (docs/kvkk-envanter.md §4): every conversation of
   * theirs goes. Their plans not yet run are cancelled and given back (to
   * tell the team and audit); a return still to make stays (PR #697 review
   * C1): its row, cut from the deleted conversation, is run by the job and
   * its outcome told to the team.
   */
  @InjectTransactionManager()
  async forgetStaff(
    userId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ cancelled: ActionRow[] }> {
    const manager = managerOf(sharedContext)
    const cancelled = await manager.execute<ActionRow[]>(
      `UPDATE ai_chat_action
          SET status = 'cancelled', error_code = 'ai.action_approver_removed', updated_at = now()
        WHERE user_id = ? AND status = 'scheduled' AND deleted_at IS NULL
        RETURNING ${ACTION_COLUMNS}`,
      [userId]
    )
    await manager.execute(`DELETE FROM ai_chat_action WHERE user_id = ? AND NOT ${KEPT_ACTION}`, [
      userId,
    ])
    await manager.execute(
      `DELETE FROM ai_chat_message WHERE conversation_id IN
         (SELECT id FROM ai_chat_conversation WHERE user_id = ?)`,
      [userId]
    )
    await manager.execute(`DELETE FROM ai_chat_conversation WHERE user_id = ?`, [userId])
    // adr/0093 Ek 2026-12-06: the shop's notes stay (they are the shop's), their author goes
    await manager.execute(`UPDATE ai_shop_note SET created_by = NULL WHERE created_by = ?`, [
      userId,
    ])
    await manager.execute(`UPDATE ai_shop_note SET updated_by = NULL WHERE updated_by = ?`, [
      userId,
    ])
    return { cancelled }
  }

  /** Conversations last touched before `before` go, with their messages; how many went. */
  @InjectTransactionManager()
  async prune(before: Date, @MedusaContext() sharedContext: Context = {}): Promise<number> {
    const manager = managerOf(sharedContext)
    await manager.execute(
      `DELETE FROM ai_chat_action WHERE conversation_id IN
         (SELECT id FROM ai_chat_conversation WHERE updated_at < ?) AND NOT ${KEPT_ACTION}`,
      [before]
    )
    // Rows kept past their conversation or their person (a return to make, a run in
    // flight) go once that is over: nothing of a removed person stays for good
    await manager.execute(
      `DELETE FROM ai_chat_action
        WHERE updated_at < ? AND NOT ${KEPT_ACTION}
          AND NOT EXISTS (SELECT 1 FROM ai_chat_conversation AS conversation
                           WHERE conversation.id = ai_chat_action.conversation_id)`,
      [before]
    )
    await manager.execute(
      `DELETE FROM ai_chat_message WHERE conversation_id IN
         (SELECT id FROM ai_chat_conversation WHERE updated_at < ?)`,
      [before]
    )
    const rows = await manager.execute<{ id: string }[]>(
      `DELETE FROM ai_chat_conversation WHERE updated_at < ? RETURNING id`,
      [before]
    )
    return rows.length
  }
}

export default AiChatModuleService
