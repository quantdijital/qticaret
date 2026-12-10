import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { runAssistantLoop } from "../../../lib/ai/assistant/loop"
import { visibleScreens } from "../../../lib/ai/assistant/screens"
import type { AssistantLocale } from "../../../lib/ai/assistant/tools"
import { withAiBreaker } from "../../../lib/ai/breaker"
import { withActions } from "../../../lib/ai/chat/actions/reply"
import type { ProposedAction } from "../../../lib/ai/chat/actions/types"
import { conversationTitle } from "../../../lib/ai/chat/blocks"
import type { Block } from "../../../lib/ai/chat/blocks"
import { TurnData } from "../../../lib/ai/chat/datasets"
import {
  MAX_CONVERSATION_MESSAGES,
  HISTORY_MESSAGES,
  historyOf,
} from "../../../lib/ai/chat/history"
import { emitProgress } from "../../../lib/ai/chat/progress"
import { chatReplyOf, noChatReply } from "../../../lib/ai/chat/reply"
import type { ChatReply } from "../../../lib/ai/chat/reply"
import { chatSystem } from "../../../lib/ai/chat/system"
import { readShopNotes, withShopNotes } from "../../../lib/ai/notes/prompt"
import { turnReadShop, withNoteSuggestion } from "../../../lib/ai/notes/suggestion"
import type { ChatToolContext } from "../../../lib/ai/chat/tools/types"
import { textTargetOf, toolConnectorWith } from "../../../lib/ai/connector-of"
import type { ToolConnector } from "../../../lib/ai/connectors/types"
import { aiValidationError } from "../../../lib/ai/errors"
import type { AiErrorKey } from "../../../lib/ai/errors"
import { failureOf, notTakenByService } from "../../../lib/ai/outcome"
import { CHAT_LOOP_LIMITS, CHAT_TASK } from "../../../lib/ai/registry/assistant-tasks"
import { redactPersonalData } from "../../../lib/ai/redact"
import { turkishDay } from "../../../lib/dashboard"
import type { StaffRole } from "../../../lib/staff/permissions"
import { AI_CHAT_MODULE } from "../../../modules/ai-chat"
import type AiChatModuleService from "../../../modules/ai-chat/service"
import { chargeTally } from "../charge-tally"
import { chatToolsFor } from "../chat-tools"
import { transportFor } from "../transport-for"
import type { AiRoute } from "../transport-for"
import { claimAssistantCall, releaseAssistantCall } from "./assistant-claims"
import type { AssistantClaim } from "./assistant-claims"
import { callRecords } from "./assistant-turn"
import type { CallRecord } from "./assistant-turn"
import { nowLine, shopZone } from "../chat-actions/zone"
import { withChoices } from "../../../lib/ai/chat/actions/choices"

/**
 * A chat turn's run (adr/0093): the person's own conversation read back
 * as the model's history, the assistant's loop with the read tools their
 * role allows, and the reply assembled as blocks. Nothing is kept here:
 * the calls are recorded and the turn saved by the steps after it.
 */

/** A chat turn waits for its answer at most this long (adr/0093 §6). */
export const CHAT_TURN_TIMEOUT_MS = 180_000
/** Characters a read tool's datasets may take; the rest of a result is its totals. */
const RESULT_BUDGET = CHAT_LOOP_LIMITS.toolResultChars - 2_500

export const chatConversationGone = () =>
  new MedusaError(MedusaError.Types.NOT_FOUND, "ai.assistant_conversation_gone")

export interface ChatRunInput {
  user_id: string
  role: StaffRole
  service: string
  operation?: string | null | undefined
  features: string[]
  conversation_id: string | null
  message: string
  locale: AssistantLocale
  /**
   * The streaming route's listener for the turn's live steps (`progress.ts`); null for
   * the plain route. An id only: the steps it hears name tools, never words.
   */
  progress_id: string | null
}

export interface ChatRunOutput {
  conversation_id: string | null
  /** The title a conversation this turn opens gets. */
  title: string
  user: { blocks: Block[]; model_context: { text: string } }
  /** The reply to keep; null when the turn did not answer. */
  assistant: {
    blocks: Block[]
    model_context: ChatReply["context"]
    /** The follow-up questions offered under the reply, gated (`followups.ts`). */
    suggestions: string[]
    /** The actions its cards propose (adr/0093 Ek 2026-12-04), kept with it. */
    actions: ProposedAction[]
  } | null
  error: { kind: "provider" | "refused"; key: AiErrorKey; code: string } | null
  model: string
  calls: CallRecord[]
  tool_counts: Record<string, number>
  /** The kinds of personal data the turn's tools read (`customer`), for the audit trail. */
  sensitive: string[]
  /** How many shop notes the model was given (adr/0093 Ek 2026-12-06); 0: none. */
  notes_used: number
}

export const chatRunStep = createStep("ai-chat-run", async (input: ChatRunInput, { container }) => {
  const chat = container.resolve<AiChatModuleService>(AI_CHAT_MODULE)
  if (input.conversation_id !== null) {
    // The person's own only: another's reads as none (IDOR)
    const own = await chat.findFor(input.user_id, input.conversation_id)
    if (own === null) {
      throw chatConversationGone()
    }
    if ((await chat.countMessages(own.id)) >= MAX_CONVERSATION_MESSAGES) {
      throw aiValidationError("ai.chat_conversation_full")
    }
  }
  const history =
    input.conversation_id === null
      ? []
      : historyOf(await chat.messagesOf(input.conversation_id, HISTORY_MESSAGES))
  const features = new Set(input.features)
  const screens = visibleScreens(input.role, features)
  const userText = redactPersonalData(input.message)
  const turn = new TurnData()
  // adr/0093 Ek 2026-12-06: the shop's notes, after the fixed instruction as data
  const notes = await readShopNotes(container, "assistant")
  const base = {
    conversation_id: input.conversation_id,
    title: conversationTitle(userText),
    user: {
      blocks: [{ type: "text" as const, text: userText }],
      model_context: { text: userText },
    },
    assistant: null,
    model: textTargetOf(input.service, "text")?.target.model ?? "",
    notes_used: notes.count,
  }
  const stopped = (
    error: NonNullable<ChatRunOutput["error"]>,
    calls: CallRecord[],
    counts: Record<string, number>
  ) =>
    new StepResponse<ChatRunOutput>({
      ...base,
      error,
      calls,
      tool_counts: counts,
      sensitive: [...turn.sensitive],
    })
  let route: AiRoute
  const tally = chargeTally()
  try {
    route = await transportFor(container, {
      service: input.service,
      capability: "text",
      task: CHAT_TASK.id,
      operation: input.operation,
      onCharge: tally.onCharge,
    })
  } catch (caught) {
    const failure = failureOf(caught)
    return stopped({ kind: "provider", key: failure.key, code: failure.code }, [], {})
  }
  const monthly = route.transport.funding === "own_key"
  const inner = toolConnectorWith(route.service.id, route.transport)
  const connector: ToolConnector = {
    converse: (request) =>
      withAiBreaker({ service: input.service, capability: "text" }, () => inner.converse(request)),
  }
  const claims: AssistantClaim[] = []
  const refused: { by: "daily_limit" | "credits" | null } = { by: null }
  const zone = await shopZone(container)
  const context: ChatToolContext = {
    role: input.role,
    locale: input.locale,
    screens,
    scope: container,
    turn,
    resultBudget: RESULT_BUDGET,
    user_id: input.user_id,
    zone,
  }
  const tools = chatToolsFor(input.role, features)
  const loop = await runAssistantLoop<ChatToolContext>({
    connector,
    system: withShopNotes(
      chatSystem(input.locale, turkishDay(new Date()), nowLine(zone, new Date())),
      notes
    ),
    history,
    message: userText,
    tools,
    context,
    limits: CHAT_LOOP_LIMITS,
    claim: async () => {
      const claimed = await claimAssistantCall(container, input.user_id, new Date(), monthly)
      if (!claimed.ok) {
        refused.by = claimed.reason
        return false
      }
      claims.push(claimed.claim)
      return true
    },
    signal: AbortSignal.timeout(CHAT_TURN_TIMEOUT_MS),
    onProgress: (step) => {
      emitProgress(input.progress_id, step)
    },
  })
  const lastClaim = claims[claims.length - 1]
  if (loop.status === "failed") {
    const failure = failureOf(loop.error)
    if (lastClaim && notTakenByService(failure.key, failure.code)) {
      await releaseAssistantCall(container, input.user_id, lastClaim)
    }
    return stopped(
      { kind: "provider", key: failure.key, code: failure.code },
      callRecords(loop, null, tally),
      loop.toolCounts
    )
  }
  // Out of calls with tables or charts shown: they are the answer, under a fixed line
  const shownOnly = loop.status === "turn_limit" && turn.blocks.length > 0
  if (loop.status !== "answered" && !shownOnly) {
    const key: AiErrorKey =
      loop.status === "turn_limit"
        ? "ai.assistant_turn_limit"
        : refused.by === "credits"
          ? "ai.credits_exhausted"
          : "ai.assistant_daily_limit"
    return stopped(
      { kind: "refused", key, code: loop.status },
      callRecords(loop, null, tally),
      loop.toolCounts
    )
  }
  const worded: ChatReply =
    loop.text === null && !shownOnly && turn.actions.length === 0
      ? noChatReply(input.locale)
      : chatReplyOf(loop.text ?? "", turn, screens, input.locale)
  // adr/0093 Ek 2026-12-04: the turn's action cards, only beside a reply the gate passed
  const { reply, actions } = withActions(
    worded,
    turn,
    screens,
    input.locale,
    input.user_id,
    new Date()
  )
  const passed = reply.problems.length === 0
  // adr/0093 Ek "Belirsiz adlar": the records a name fitted, offered in the questions' place
  const offered = withChoices(reply.context, turn, input.locale)
  return new StepResponse<ChatRunOutput>({
    ...base,
    assistant: {
      // A note offered, only beside a reply the gate passed, only to who writes the notes,
      // and never on a turn that read the shop's records
      blocks: passed
        ? withNoteSuggestion(reply.blocks, turn, input.role, turnReadShop(tools, loop.toolCounts))
        : reply.blocks,
      model_context: passed ? offered.context : reply.context,
      // A reply the gate turned down offers nothing to ask next
      suggestions: passed ? offered.suggestions : [],
      actions,
    },
    error: null,
    calls: callRecords(loop, reply, tally),
    tool_counts: loop.toolCounts,
    // A reply the gate turned down shows no block: nothing personal was shown
    sensitive: passed ? [...turn.sensitive] : [],
  })
})
