import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"
import type { ActionRow } from "../../lib/ai/chat/actions/block"
import type { ActionStatus } from "../../lib/ai/chat/actions/types"
import { AiChatAction } from "./models/ai-chat-action"
import { AiChatConversation } from "./models/ai-chat-conversation"
import { AiChatMessage } from "./models/ai-chat-message"

type Executor = Pick<EntityManager, "execute">

export const managerOf = (context: Context): Executor =>
  (context.transactionManager ?? context.manager) as Executor

/** An action as a turn keeps it, beside its reply (its id made before the card was). */
export type NewAction = Pick<
  ActionRow,
  "id" | "kind" | "locale" | "payload" | "preview" | "expires_at"
>

export const ACTION_COLUMNS =
  "id, user_id, conversation_id, message_id, kind, locale, payload, preview, status, result, error_code, expires_at, undo_until, created_at"

/** What settling a claimed action writes. */
export interface ActionSettle {
  status: ActionStatus
  result?: ActionRow["result"]
  error_code?: string | null
  undo_until?: Date | null
}

/** Writes an action's row in the manager's transaction (the turn's own). */
export async function insertAction(
  manager: Executor,
  owner: { user_id: string; conversation_id: string; message_id: string },
  action: NewAction,
  at: Date
): Promise<void> {
  await manager.execute(
    `INSERT INTO ai_chat_action
       (id, user_id, conversation_id, message_id, kind, locale, payload, preview, status,
        expires_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, 'proposed', ?, ?, ?)`,
    [
      action.id,
      owner.user_id,
      owner.conversation_id,
      owner.message_id,
      action.kind,
      action.locale,
      JSON.stringify(action.payload),
      JSON.stringify(action.preview),
      new Date(action.expires_at),
      at,
      at,
    ]
  )
}

/**
 * The chat's actions (adr/0093 Ek 2026-12-04). Every read and write names
 * the asker and matches them in the statement itself: an action is never
 * reached by its id alone. A state change is one conditional statement,
 * so two clicks cannot both take it.
 */
export class AiChatActionStore extends MedusaService({
  AiChatConversation,
  AiChatMessage,
  AiChatAction,
}) {
  /** The person's own action; null when it is another's or none. */
  @InjectManager()
  async actionFor(
    userId: string,
    id: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ActionRow | null> {
    const [row] = await managerOf(sharedContext).execute<ActionRow[]>(
      `SELECT ${ACTION_COLUMNS} FROM ai_chat_action
        WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
      [id, userId]
    )
    return row ?? null
  }

  /** The person's own actions among these ids. */
  @InjectManager()
  async actionsFor(
    userId: string,
    ids: readonly string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ActionRow[]> {
    if (ids.length === 0) {
      return []
    }
    return await managerOf(sharedContext).execute<ActionRow[]>(
      `SELECT ${ACTION_COLUMNS} FROM ai_chat_action
        WHERE user_id = ? AND id IN (${ids.map(() => "?").join(", ")}) AND deleted_at IS NULL`,
      [userId, ...ids]
    )
  }

  /**
   * Moves the person's action from `from` to `to` in one statement; null
   * when it was not in `from` (or is not theirs). With `openUntil`, a
   * proposal past its time is not taken.
   */
  @InjectTransactionManager()
  async claimAction(
    userId: string,
    id: string,
    move: {
      from: ActionStatus
      to: ActionStatus
      now: Date
      unexpired?: boolean
      undoOpen?: boolean
    },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ActionRow | null> {
    const [row] = await managerOf(sharedContext).execute<ActionRow[]>(
      `UPDATE ai_chat_action SET status = ?, updated_at = ?
        WHERE id = ? AND user_id = ? AND status = ? AND deleted_at IS NULL
          ${move.unexpired === true ? "AND expires_at > ?" : ""}
          ${move.undoOpen === true ? "AND undo_until > ?" : ""}
        RETURNING ${ACTION_COLUMNS}`,
      [
        move.to,
        move.now,
        id,
        userId,
        move.from,
        ...(move.unexpired === true ? [move.now] : []),
        ...(move.undoOpen === true ? [move.now] : []),
      ]
    )
    return row ?? null
  }

  /** Writes how a claimed action ended. */
  @InjectTransactionManager()
  async settleAction(
    id: string,
    settle: ActionSettle,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ActionRow | null> {
    const [row] = await managerOf(sharedContext).execute<ActionRow[]>(
      `UPDATE ai_chat_action
          SET status = ?, result = COALESCE(?::jsonb, result), error_code = ?,
              undo_until = ?, updated_at = ?
        WHERE id = ? RETURNING ${ACTION_COLUMNS}`,
      [
        settle.status,
        settle.result === undefined || settle.result === null
          ? null
          : JSON.stringify(settle.result),
        settle.error_code ?? null,
        settle.undo_until ?? null,
        new Date(),
        id,
      ]
    )
    return row ?? null
  }

  /**
   * A reply the server writes into the person's own conversation (an
   * action's outcome); null when the conversation is gone or not theirs.
   */
  @InjectTransactionManager()
  async appendReply(
    userId: string,
    conversationId: string,
    message: { blocks: unknown; model_context: unknown },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{
    id: string
    conversation_id: string
    role: "assistant"
    blocks: unknown
    model_context: unknown
    suggestions: null
    created_at: Date
  } | null> {
    const manager = managerOf(sharedContext)
    const now = new Date()
    const touched = await manager.execute<{ id: string }[]>(
      `UPDATE ai_chat_conversation SET updated_at = ?
        WHERE id = ? AND user_id = ? AND deleted_at IS NULL RETURNING id`,
      [now, conversationId, userId]
    )
    if (touched.length === 0) {
      return null
    }
    const id = generateEntityId(undefined, "aimsg")
    await manager.execute(
      `INSERT INTO ai_chat_message
         (id, conversation_id, role, blocks, model_context, created_at, updated_at)
       VALUES (?, ?, 'assistant', ?::jsonb, ?::jsonb, ?, ?)`,
      [
        id,
        conversationId,
        JSON.stringify(message.blocks),
        JSON.stringify(message.model_context),
        now,
        now,
      ]
    )
    return {
      id,
      conversation_id: conversationId,
      role: "assistant",
      blocks: message.blocks,
      model_context: message.model_context,
      suggestions: null,
      created_at: now,
    }
  }
}
