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
import { CARD_ROWS } from "../../lib/ai/chat/actions/types"
import type { ActionStatus } from "../../lib/ai/chat/actions/types"
import { AiChatAction } from "./models/ai-chat-action"
import { AiChatConversation } from "./models/ai-chat-conversation"
import { AiChatMessage } from "./models/ai-chat-message"
import { AiShopNote } from "./models/ai-shop-note"

type Executor = Pick<EntityManager, "execute">

export const managerOf = (context: Context): Executor =>
  (context.transactionManager ?? context.manager) as Executor

/** An action as a turn keeps it, beside its reply (its id made before the card was). */
export type NewAction = Pick<
  ActionRow,
  "id" | "kind" | "locale" | "payload" | "preview" | "expires_at" | "run_at" | "revert_at"
>

export const ACTION_COLUMNS =
  "id, user_id, conversation_id, message_id, kind, locale, payload, preview, status, result, error_code, expires_at, undo_until, run_at, revert_at, ran_at, reminded_at, approved_at, created_at, updated_at"

/**
 * The columns with the preview's table cut to the card's first rows and
 * its full count kept (a conversation read draws cards, not whole tables).
 */
export const CARD_COLUMNS = ACTION_COLUMNS.replace(
  "preview,",
  `CASE WHEN jsonb_typeof(preview->'table') = 'object' THEN
     jsonb_set(
       jsonb_set(preview, '{table,rows}', COALESCE((
         SELECT jsonb_agg(t.r ORDER BY t.i)
           FROM jsonb_array_elements(preview->'table'->'rows') WITH ORDINALITY AS t(r, i)
          WHERE t.i <= ${String(CARD_ROWS)}), '[]'::jsonb)),
       '{table,total_rows}', to_jsonb(jsonb_array_length(preview->'table'->'rows')))
   ELSE preview END AS preview,`
)

/** What settling a claimed action writes. */
export interface ActionSettle {
  status: ActionStatus
  result?: ActionRow["result"]
  error_code?: string | null
  undo_until?: Date | null
  /** When it ran (a run's settle); left as it is when absent. */
  ran_at?: Date
  /** The planned return: null takes it off (it ran, failed or was cancelled); absent keeps it. */
  revert_at?: null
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
        expires_at, run_at, revert_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, 'proposed', ?, ?, ?, ?, ?)`,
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
      action.run_at === null ? null : new Date(action.run_at),
      action.revert_at === null ? null : new Date(action.revert_at),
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
  // adr/0093 Ek 2026-12-06: "Mağaza notları" (`notes-store.ts`)
  AiShopNote,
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
      `SELECT ${CARD_COLUMNS} FROM ai_chat_action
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
      from: ActionStatus | readonly ActionStatus[]
      to: ActionStatus
      now: Date
      unexpired?: boolean
      undoOpen?: boolean
      /** The person's approval (a confirm, now or for later): its time kept. */
      approve?: boolean
    },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ActionRow | null> {
    const from: readonly ActionStatus[] = typeof move.from === "string" ? [move.from] : move.from
    const [row] = await managerOf(sharedContext).execute<ActionRow[]>(
      `UPDATE ai_chat_action SET status = ?, updated_at = ?
          ${move.approve === true ? ", approved_at = ?" : ""}
        WHERE id = ? AND user_id = ? AND deleted_at IS NULL
          AND status IN (${from.map(() => "?").join(", ")})
          ${move.unexpired === true ? "AND expires_at > ?" : ""}
          ${move.undoOpen === true ? "AND undo_until > ?" : ""}
        RETURNING ${ACTION_COLUMNS}`,
      [
        move.to,
        move.now,
        ...(move.approve === true ? [move.now] : []),
        id,
        userId,
        ...from,
        ...(move.unexpired === true ? [move.now] : []),
        ...(move.undoOpen === true ? [move.now] : []),
      ]
    )
    return row ?? null
  }

  /**
   * A confirm's progress: what is written so far (the undo it needs) kept
   * on the row, which is also its sign of life. Only while confirmed.
   */
  @InjectTransactionManager()
  async saveProgress(
    id: string,
    undo: Record<string, unknown>,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await managerOf(sharedContext).execute(
      `UPDATE ai_chat_action SET result = jsonb_build_object('undo', ?::jsonb), updated_at = ?
        WHERE id = ? AND status = 'confirmed'`,
      [JSON.stringify(undo), new Date(), id]
    )
  }

  /** An undo's sign of life (its undo data stays as the confirm wrote it). */
  @InjectTransactionManager()
  async touchAction(id: string, @MedusaContext() sharedContext: Context = {}): Promise<void> {
    await managerOf(sharedContext).execute(
      `UPDATE ai_chat_action SET updated_at = ? WHERE id = ? AND status = 'undoing'`,
      [new Date(), id]
    )
  }

  /**
   * A run cut short (no sign of life since `stuck.cutoff`) written as
   * failed, interrupted, with the undo window the card already showed;
   * null when it moved meanwhile.
   */
  @InjectTransactionManager()
  async failStuck(
    userId: string,
    id: string,
    stuck: { cutoff: Date; undo_until: Date | null },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ActionRow | null> {
    const [row] = await managerOf(sharedContext).execute<ActionRow[]>(
      // A run cut short keeps its planned return for what it wrote (that return stands for
      // "Geri al"); a return cut short was tried: its plan ends, "Geri al" is left
      `UPDATE ai_chat_action
          SET status = 'failed', error_code = 'ai.action_interrupted',
              undo_until = CASE WHEN status = 'confirmed' AND revert_at IS NOT NULL
                THEN NULL ELSE CAST(? AS timestamptz) END,
              revert_at = CASE WHEN status = 'undoing' THEN NULL ELSE revert_at END
        WHERE id = ? AND user_id = ? AND deleted_at IS NULL
          AND status IN ('confirmed', 'undoing') AND updated_at <= ?
        RETURNING ${ACTION_COLUMNS}`,
      [stuck.undo_until, id, userId, stuck.cutoff]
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
              undo_until = ?, ran_at = COALESCE(?, ran_at),
              revert_at = CASE WHEN ? THEN NULL ELSE revert_at END, updated_at = ?
        WHERE id = ? RETURNING ${ACTION_COLUMNS}`,
      [
        settle.status,
        settle.result === undefined || settle.result === null
          ? null
          : JSON.stringify(settle.result),
        settle.error_code ?? null,
        settle.undo_until ?? null,
        settle.ran_at ?? null,
        settle.revert_at === null,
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
