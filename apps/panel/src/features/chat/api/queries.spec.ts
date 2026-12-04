import { QueryClient, QueryObserver } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PLANNED_REFRESH_MS, conversationQuery, hasLiveCard } from "./queries"
import type { ActionBlock, ConversationDetail } from "./types"

/**
 * An open conversation with a planned card is read again every minute
 * (browser walk 2026-12-04: the card stayed "Planlandı" until a reload
 * once the job had run it); one with none is not.
 */

const getConversation = vi.hoisted(() => vi.fn())
vi.mock("./chat", () => ({
  getConversation,
  deleteConversation: vi.fn(),
  listConversations: vi.fn(),
  renameConversation: vi.fn(),
}))

const card = (over: Partial<ActionBlock>): ActionBlock =>
  ({ type: "action", action_id: "aiact_1", status: "done", ...over }) as ActionBlock

const detail = (...blocks: ActionBlock[]): ConversationDetail => ({
  conversation: { id: "aichat_1", title: "", created_at: "", updated_at: "" },
  messages: [{ id: "m1", role: "assistant", created_at: "", blocks }],
})

describe("a live card", () => {
  it("is a plan waiting, a return ahead or a run under way", () => {
    expect(hasLiveCard(detail(card({ status: "scheduled" })))).toBe(true)
    expect(hasLiveCard(detail(card({ status: "done", can_cancel_revert: true })))).toBe(true)
    expect(hasLiveCard(detail(card({ status: "confirmed" })))).toBe(true)
    expect(hasLiveCard(detail(card({ status: "done" })))).toBe(false)
    expect(hasLiveCard(detail(card({ status: "proposed" })))).toBe(false)
    expect(hasLiveCard(undefined)).toBe(false)
  })
})

describe("the open conversation's refresh", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    getConversation.mockReset()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const watch = async (first: ConversationDetail) => {
    getConversation.mockResolvedValue(first)
    const client = new QueryClient()
    const observer = new QueryObserver(client, conversationQuery("aichat_1"))
    const stop = observer.subscribe(() => undefined)
    await vi.advanceTimersByTimeAsync(0)
    return stop
  }

  it("reads it again every minute while it holds a planned card", async () => {
    const stop = await watch(detail(card({ status: "scheduled" })))
    expect(getConversation).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(PLANNED_REFRESH_MS)
    expect(getConversation).toHaveBeenCalledTimes(2)
    stop()
  })

  it("leaves it alone with no live card", async () => {
    const stop = await watch(detail(card({ status: "done" })))
    await vi.advanceTimersByTimeAsync(PLANNED_REFRESH_MS * 2)
    expect(getConversation).toHaveBeenCalledTimes(1)
    stop()
  })

  it("does not poll in the background", () => {
    expect(conversationQuery("aichat_1").refetchIntervalInBackground).toBe(false)
  })
})
