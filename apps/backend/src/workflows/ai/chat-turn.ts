import { WorkflowResponse, createWorkflow, transform } from "@medusajs/framework/workflows-sdk"
import type { AssistantLocale } from "../../lib/ai/assistant/tools"
import { assistantRecordStep } from "./steps/assistant-record"
import { assistantAccessStep } from "./steps/assistant-turn"
import { chatSaveStep } from "./steps/chat-save"
import type { AuditWho } from "./steps/chat-save"
import { chatRunStep } from "./steps/chat-turn"

export interface ChatTurnInput {
  user_id: string
  /** The conversation to go on with; left out, the turn opens one. */
  conversation_id?: string | null | undefined
  /** The person's new message, as validated by the route. */
  message: string
  locale?: AssistantLocale | undefined
  service?: string | null | undefined
  /** Who asks and from where, for the audit trail when the turn reads personal data. */
  audit: AuditWho
  /** The route the turn came through, for the audit entry; left out: the plain route. */
  route?: string | undefined
  /**
   * The streaming route's listener for the live steps (`lib/ai/chat/progress.ts`): a
   * random id the route made, never the client's; left out by the plain route.
   */
  progress_id?: string | null | undefined
}

/**
 * One turn of the chat page (adr/0093): the side assistant's access
 * (role, the shop's flag, a service with verified tool calling); the loop
 * with the read tools the person's role allows, each model call claimed
 * against the day's ceilings; every call recorded without its text; the
 * turn kept under the person's own conversation. A turn that did not
 * answer comes back with its error, raised by the route once the calls
 * are recorded, and keeps nothing. Neither `store` nor a retention may
 * be turned on: the person's words must not be kept in
 * `workflow_execution`.
 */
export const chatTurnWorkflow = createWorkflow("ai-chat-turn", (input: ChatTurnInput) => {
  const access = assistantAccessStep(
    transform({ input }, ({ input }) => ({
      user_id: input.user_id,
      service: input.service ?? null,
    }))
  )
  const run = chatRunStep(
    transform({ input, access }, ({ input, access }) => ({
      user_id: input.user_id,
      role: access.role,
      service: access.service,
      operation: access.operation,
      features: access.features,
      conversation_id: input.conversation_id ?? null,
      message: input.message,
      locale: input.locale ?? "tr",
      progress_id: input.progress_id ?? null,
    }))
  )
  // Recorded before the turn is kept: a call made stays in `ai_usage` whatever follows
  const recorded = assistantRecordStep(
    transform({ input, access, run }, ({ input, access, run }) => ({
      user_id: input.user_id,
      service: access.service,
      funding: access.funding,
      model: run.model,
      calls: run.calls,
      tool_counts: run.tool_counts,
      outcome: run.error === null ? "answered" : run.error.code,
    }))
  )
  const saved = chatSaveStep(
    transform({ input, run, recorded }, ({ input, run }) => ({
      user_id: input.user_id,
      conversation_id: run.conversation_id,
      title: run.title,
      user: run.user,
      assistant: run.assistant,
      sensitive: run.sensitive,
      audit: input.audit,
      action: input.route ?? "POST /admin/ai/chat/turns",
    }))
  )
  return new WorkflowResponse(
    transform({ access, run, saved }, ({ access, run, saved }) => ({
      service: access.service,
      error: run.error,
      turn: saved,
      // Whom the reply's aliases stand for: the route puts the names in (`names.ts`)
      customers: run.assistant?.model_context.customers ?? {},
      // adr/0093 Ek 2026-12-06: the panel's small "notes used" mark
      notes_used: run.notes_used,
    }))
  )
})
