import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import type { Block } from "../../../lib/ai/chat/blocks"
import { AI_CHAT_MODULE } from "../../../modules/ai-chat"
import type AiChatModuleService from "../../../modules/ai-chat/service"
import type { ChatConversationRow, ChatMessageRow } from "../../../modules/ai-chat/service"
import type { NewAction } from "../../../modules/ai-chat/actions-store"
import { AUDIT_LOG_MODULE } from "../../../modules/audit-log"
import type AuditLogModuleService from "../../../modules/audit-log/service"
import type { AuditEntryInput } from "../../../modules/audit-log/service"
import { chatConversationGone } from "./chat-turn"

/** A kept message's blocks, as JSON, at most; tables and charts past it are left out. */
export const MAX_STORED_BLOCK_CHARS = 200_000

/** The blocks that fit what a message keeps: from the first, a block too many is dropped. */
export function storedBlocks(blocks: readonly Block[]): Block[] {
  const kept: Block[] = []
  let size = 0
  for (const block of blocks) {
    const length = JSON.stringify(block).length
    if (size + length > MAX_STORED_BLOCK_CHARS) {
      continue
    }
    size += length
    kept.push(block)
  }
  return kept
}

export type AuditWho = Pick<
  AuditEntryInput,
  "actor_type" | "actor_id" | "request_id" | "ip" | "user_agent"
>

export interface ChatSaveInput {
  user_id: string
  conversation_id: string | null
  title: string
  user: { blocks: Block[]; model_context: unknown }
  /** Null: the turn did not answer and nothing is kept. */
  assistant: {
    blocks: Block[]
    model_context: unknown
    suggestions?: string[]
    actions?: NewAction[]
  } | null
  sensitive: string[]
  audit: AuditWho
  /** The route the turn came through, as the audit entry names it (`POST /admin/ai/chat/turns…`). */
  action: string
}

/** A conversation and a message as the panel reads them (the contract's types). */
export const conversationView = (row: ChatConversationRow) => ({
  id: row.id,
  title: row.title,
  created_at: new Date(row.created_at).toISOString(),
  updated_at: new Date(row.updated_at).toISOString(),
})

/** The follow-up questions a message keeps; none when the column holds no list of words. */
const suggestionsOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((each): each is string => typeof each === "string" && each !== "")
    : []

export const messageView = (row: ChatMessageRow) => {
  const suggestions = suggestionsOf(row.suggestions)
  return {
    id: row.id,
    role: row.role,
    created_at: new Date(row.created_at).toISOString(),
    blocks: Array.isArray(row.blocks) ? (row.blocks as Block[]) : [],
    // adr/0093 Ek 2026-12-03: only on a reply that offers some
    ...(suggestions.length === 0 ? {} : { suggestions }),
  }
}

interface ChatUndo {
  conversation_id: string
  message_ids: string[]
  created: boolean
}

export interface ChatSaved {
  conversation: ReturnType<typeof conversationView>
  user_message: ReturnType<typeof messageView>
  message: ReturnType<typeof messageView>
}

/**
 * Keeps the turn (adr/0093 §5): the person's message and the reply under
 * their own conversation, in one transaction. A turn whose tools read
 * customers by name is first written to the audit trail as a read of
 * personal data (adr/0011, as the customers report's route is): no
 * record, no reply. Undone by deleting what it wrote.
 */
export const chatSaveStep = createStep(
  "ai-chat-save",
  async (input: ChatSaveInput, { container }) => {
    if (input.assistant === null) {
      return new StepResponse<ChatSaved | null, ChatUndo | null>(null, null)
    }
    if (input.sensitive.length > 0) {
      const audit = container.resolve<AuditLogModuleService>(AUDIT_LOG_MODULE)
      for (const kind of input.sensitive) {
        await audit.record({
          kind: "sensitive_read",
          action: input.action,
          resource_type: kind,
          resource_id: null,
          changes: { tool: "customers_report" },
          ...input.audit,
        })
      }
    }
    const chat = container.resolve<AiChatModuleService>(AI_CHAT_MODULE)
    const turn = await chat.appendTurn({
      user_id: input.user_id,
      conversation_id: input.conversation_id,
      title: input.title,
      user: { blocks: storedBlocks(input.user.blocks), model_context: input.user.model_context },
      assistant: {
        blocks: storedBlocks(input.assistant.blocks),
        model_context: input.assistant.model_context,
        suggestions: input.assistant.suggestions ?? [],
      },
      // adr/0093 Ek 2026-12-04: the actions its cards propose, in the same transaction
      actions: input.assistant.actions ?? [],
    })
    if (turn === null) {
      // Deleted while the model was answering
      throw chatConversationGone()
    }
    return new StepResponse<ChatSaved | null, ChatUndo | null>(
      {
        conversation: conversationView(turn.conversation),
        user_message: messageView(turn.user_message),
        message: messageView(turn.message),
      },
      {
        conversation_id: turn.conversation.id,
        message_ids: [turn.user_message.id, turn.message.id],
        created: turn.created,
      }
    )
  },
  async (undo, { container }) => {
    if (!undo) {
      return
    }
    await container.resolve<AiChatModuleService>(AI_CHAT_MODULE).dropTurn(undo)
  }
)
