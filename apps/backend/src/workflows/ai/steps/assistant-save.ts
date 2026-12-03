import type { MedusaContainer } from "@medusajs/framework/types"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import {
  conversationKey,
  conversationStore,
  saveConversation,
} from "../../../lib/ai/assistant/conversation"
import type { ConversationRecord } from "../../../lib/ai/assistant/conversation"
import { AUDIT_LOG_MODULE } from "../../../modules/audit-log"
import type AuditLogModuleService from "../../../modules/audit-log/service"
import type { AuditEntryInput } from "../../../modules/audit-log/service"

export type AuditWho = Pick<
  AuditEntryInput,
  "actor_type" | "actor_id" | "request_id" | "ip" | "user_agent"
>

/**
 * A turn whose tools read customers, written to the audit trail as a read
 * of personal data (adr/0011): one entry for each kind read. The chat page
 * and the side assistant both write it before they keep the turn.
 */
export async function recordSensitiveReads(
  container: Pick<MedusaContainer, "resolve">,
  input: { sensitive: readonly string[]; action: string; audit: AuditWho }
): Promise<void> {
  if (input.sensitive.length === 0) {
    return
  }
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

export interface AssistantSaveInput {
  conversation_id: string
  record: ConversationRecord | null
  sensitive: string[]
  audit: AuditWho
  /** The route the turn came through, as the audit entry names it. */
  action: string
}

/**
 * Keeps the conversation under the person's key, after a turn that read
 * customers is written to the audit trail as the chat page's is. Undone by
 * putting back what was there before (or nothing), so a failed turn leaves
 * the conversation as it was.
 */
export const assistantSaveStep = createStep(
  "ai-assistant-save",
  async (input: AssistantSaveInput, { container }) => {
    if (input.record === null) {
      return new StepResponse(false, null)
    }
    await recordSensitiveReads(container, input)
    const store = conversationStore()
    const key = conversationKey(input.record.user_id, input.conversation_id)
    const previous = await store.get(key)
    await saveConversation(store, input.conversation_id, input.record)
    return new StepResponse(true, { key, id: input.conversation_id, previous })
  },
  async (undo) => {
    if (!undo) {
      return
    }
    const store = conversationStore()
    if (undo.previous === null) {
      await store.remove(undo.key)
      return
    }
    await saveConversation(store, undo.id, undo.previous)
  }
)
