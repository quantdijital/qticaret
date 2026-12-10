import { postAi } from "@/features/ai/api/suggestions"
import { sdk } from "@/lib/sdk"
import { conversationOf, detailOf, messageOf, pageOf } from "./read"
import type { ChatTurnAnswer, Conversation, ConversationDetail, ConversationPage } from "./types"

/**
 * The chat page's routes (`/admin/ai/chat/*`). A turn goes through
 * `postAi`, which keeps a failure's key and the other services to try;
 * the rest through the SDK.
 */

export const BASE = "/admin/ai/chat"
export const PAGE_SIZE = 30
/** A turn with no answer after this long is given up on; streamed, with no event this long. */
export const TURN_TIMEOUT_MS = 90_000
/** A streamed turn is given up on after this long, events or not (the server's own limit). */
export const TURN_HARD_CAP_MS = 180_000

/** A turn given up on after `TURN_TIMEOUT_MS`. */
export class ChatTimeoutError extends Error {
  constructor() {
    super("chat: turn timed out")
    this.name = "ChatTimeoutError"
  }
}

export interface ChatTurnRequest {
  conversationId: string | null
  message: string
  /** Only after a failure: the other service picked. */
  service?: string | undefined
  locale: "tr" | "en"
  /**
   * One message sent (`crypto.randomUUID`): the same for its stream, the plain
   * route after it and "Yeniden dene", so the backend runs and charges it once.
   */
  turnId: string
}

/** A turn's body as the routes take it. */
export const turnBodyOf = (request: ChatTurnRequest) => ({
  ...(request.conversationId === null ? {} : { conversation_id: request.conversationId }),
  message: request.message,
  ...(request.service === undefined ? {} : { service: request.service }),
  locale: request.locale,
  turn_id: request.turnId,
})

/** A turn's answer read; a body that is not one is an error. */
export function turnAnswerOf(value: unknown): ChatTurnAnswer {
  const data = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>
  const conversation = conversationOf(data["conversation"])
  const mine = messageOf(data["user_message"])
  const reply = messageOf(data["message"])
  if (!conversation || !mine || !reply) {
    throw new Error("chat: no answer")
  }
  const used = data["notes_used"]
  const notes = typeof used === "number" && Number.isInteger(used) && used > 0 ? used : 0
  return {
    conversation,
    user_message: mine,
    message: notes > 0 ? { ...reply, notes_used: notes } : reply,
  }
}

/** `POST /admin/ai/chat/turns`: the person's message and the reply, saved to the conversation. */
export async function postChatTurn(request: ChatTurnRequest): Promise<ChatTurnAnswer> {
  const abort = new AbortController()
  const timer = setTimeout(() => {
    abort.abort()
  }, TURN_TIMEOUT_MS)
  try {
    return turnAnswerOf(await postAi(`${BASE}/turns`, turnBodyOf(request), abort.signal))
  } catch (failure) {
    throw abort.signal.aborted ? new ChatTimeoutError() : failure
  } finally {
    clearTimeout(timer)
  }
}

/** `GET …/conversations`: the asker's own, the latest first. */
export async function listConversations(offset: number): Promise<ConversationPage> {
  return pageOf(
    await sdk.client.fetch(`${BASE}/conversations`, {
      query: { limit: PAGE_SIZE, offset },
    })
  )
}

/** Where a turn sent before stands: running, answered into a conversation, or not held. */
export type TurnStatus =
  { status: "running" } | { status: "done"; conversationId: string } | { status: "unknown" }

/** `GET …/turns/:turn_id`: one's own turn, read without running it; anything else is unknown. */
export async function getTurnStatus(turnId: string): Promise<TurnStatus> {
  const data = await sdk.client.fetch<{ status?: unknown; conversation_id?: unknown }>(
    `${BASE}/turns/${encodeURIComponent(turnId)}`
  )
  if (data.status === "running") {
    return { status: "running" }
  }
  return data.status === "done" && typeof data.conversation_id === "string"
    ? { status: "done", conversationId: data.conversation_id }
    : { status: "unknown" }
}

/** `GET …/conversations/:id`: a conversation with its messages; another person's is a 404. */
export async function getConversation(id: string): Promise<ConversationDetail> {
  return detailOf(await sdk.client.fetch(`${BASE}/conversations/${encodeURIComponent(id)}`))
}

/** `PATCH …/conversations/:id`: its title. */
export async function renameConversation(id: string, title: string): Promise<Conversation> {
  const data = await sdk.client.fetch<{ conversation?: unknown }>(
    `${BASE}/conversations/${encodeURIComponent(id)}`,
    { method: "PATCH", body: { title } }
  )
  const conversation = conversationOf(data.conversation)
  if (!conversation) {
    throw new Error("chat: no conversation")
  }
  return conversation
}

/** `DELETE …/conversations/:id`: gone for good, its messages with it. */
export async function deleteConversation(id: string): Promise<void> {
  await sdk.client.fetch(`${BASE}/conversations/${encodeURIComponent(id)}`, { method: "DELETE" })
}
