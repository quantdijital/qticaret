import type { QueryClient } from "@tanstack/react-query"
import type { AiFailure } from "@/features/ai/api/suggestions"
import { ChatTimeoutError, getConversation, listConversations } from "./chat"
import { cachedConversationIds, cachedMessageCount, landDetail } from "./queries"
import type { Conversation } from "./types"

/**
 * A turn the backend has seen before (`ai.chat_turn_in_progress`, 409;
 * adr/0093 Ek 2026-12-03): the same `turn_id` came again (the plain route
 * after a stream that failed before it opened, "Yeniden dene" after the
 * page stopped waiting). Nothing ran twice. Not an error to the person:
 * an answered one is read from its conversation; a running one is waited
 * for, the conversation (or, for a new one, the list) read every
 * `POLL_MS` until the answer shows or the turn's hard cap passes.
 */

export const TURN_IN_PROGRESS = "ai.chat_turn_in_progress"
export const POLL_MS = 3_000

export interface RepeatedTurn {
  /** Answered: the conversation it went to; null while it runs. */
  conversationId: string | null
}

/** The failure as a repeated turn, or null for any other failure. */
export function repeatedTurnOf(failure: unknown): RepeatedTurn | null {
  const bag = failure as Partial<AiFailure> | null
  return bag?.status === 409 && bag.code === TURN_IN_PROGRESS
    ? { conversationId: bag.conversationId ?? null }
    : null
}

/** What the page held when the turn was sent: the answer shows as something more. */
export interface TurnBaseline {
  /** The conversation the turn was written in; null: it opens one. */
  conversationId: string | null
  /** Its messages the page held; null: not read yet (the first poll sets it). */
  messages: number | null
  /** The conversations listed; null: not read yet (the first poll sets it). */
  listed: Set<string> | null
}

export const baselineOf = (client: QueryClient, conversationId: string | null): TurnBaseline => ({
  conversationId,
  messages: conversationId === null ? null : cachedMessageCount(client, conversationId),
  listed: conversationId === null ? cachedConversationIds(client) : null,
})

async function land(client: QueryClient, id: string): Promise<Conversation> {
  const detail = await getConversation(id)
  landDetail(client, detail)
  return detail.conversation
}

/** One look: the conversation the turn answered into, or null while it is not there yet. */
async function look(client: QueryClient, baseline: TurnBaseline): Promise<Conversation | null> {
  if (baseline.conversationId !== null) {
    const detail = await getConversation(baseline.conversationId)
    const before = baseline.messages
    baseline.messages ??= detail.messages.length
    if (before === null || detail.messages.length <= before) {
      return null
    }
    landDetail(client, detail)
    return detail.conversation
  }
  const page = await listConversations(0)
  const before = baseline.listed
  baseline.listed ??= new Set(page.conversations.map((each) => each.id))
  const made = before === null ? undefined : page.conversations.find((each) => !before.has(each.id))
  return made === undefined ? null : land(client, made.id)
}

const pause = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

/**
 * The conversation a repeated turn answered into: at once when the backend
 * named it, else once it shows; `ChatTimeoutError` past `until` (epoch ms).
 */
export async function awaitRepeatedTurn(
  client: QueryClient,
  repeat: RepeatedTurn,
  baseline: TurnBaseline,
  until: number
): Promise<Conversation> {
  if (repeat.conversationId !== null) {
    return land(client, repeat.conversationId)
  }
  for (;;) {
    const found = await look(client, baseline)
    if (found !== null) {
      return found
    }
    if (Date.now() + POLL_MS > until) {
      throw new ChatTimeoutError()
    }
    await pause(POLL_MS)
  }
}
