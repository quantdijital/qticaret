import type { QueryClient } from "@tanstack/react-query"
import type { AiFailure } from "@/features/ai/api/suggestions"
import { ChatTimeoutError, getConversation, getTurnStatus } from "./chat"
import { landDetail } from "./queries"
import type { Conversation } from "./types"

/**
 * A turn the backend has seen before (`ai.chat_turn_in_progress`, 409;
 * adr/0093 Ek 2026-12-03): the same `turn_id` came again (the plain route
 * after a stream that failed before it opened, "Yeniden dene" after the
 * page stopped waiting). Nothing ran twice. Not an error to the person:
 * an answered one is read from its conversation; a running one is waited
 * for, its own state (`GET …/turns/:turn_id`) read every `POLL_MS` until
 * it names the conversation or the turn's hard cap passes. Exact even for
 * a new conversation while another is opened in a second tab: nothing is
 * guessed from the list.
 */

export const TURN_IN_PROGRESS = "ai.chat_turn_in_progress"
export const POLL_MS = 3_000

export interface RepeatedTurn {
  /** Answered: the conversation it went to; null while it runs. */
  conversationId: string | null
}

/** The turn is no longer held (it failed, or lapsed): sending it again runs it. */
export class ChatTurnLostError extends Error {
  constructor() {
    super("chat: turn lost")
    this.name = "ChatTurnLostError"
  }
}

/** The failure as a repeated turn, or null for any other failure. */
export function repeatedTurnOf(failure: unknown): RepeatedTurn | null {
  const bag = failure as Partial<AiFailure> | null
  return bag?.status === 409 && bag.code === TURN_IN_PROGRESS
    ? { conversationId: bag.conversationId ?? null }
    : null
}

async function land(client: QueryClient, id: string): Promise<Conversation> {
  const detail = await getConversation(id)
  landDetail(client, detail)
  return detail.conversation
}

const pause = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

/**
 * The conversation a repeated turn answered into: at once when the backend
 * named it, else once its state does; `ChatTurnLostError` when the turn is
 * no longer held, `ChatTimeoutError` past `until` (epoch ms).
 */
export async function awaitRepeatedTurn(
  client: QueryClient,
  repeat: RepeatedTurn,
  turnId: string,
  until: number
): Promise<Conversation> {
  if (repeat.conversationId !== null) {
    return land(client, repeat.conversationId)
  }
  for (;;) {
    if (Date.now() + POLL_MS > until) {
      throw new ChatTimeoutError()
    }
    await pause(POLL_MS)
    const state = await getTurnStatus(turnId)
    if (state.status === "done") {
      return land(client, state.conversationId)
    }
    if (state.status === "unknown") {
      throw new ChatTurnLostError()
    }
  }
}
