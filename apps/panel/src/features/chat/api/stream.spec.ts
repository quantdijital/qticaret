import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ChatTimeoutError, TURN_HARD_CAP_MS } from "./chat"
import { eventOf, sendChatTurn, streamChatTurn } from "./stream"
import type { ChatStep } from "./types"

const fetchMock = vi.fn()
const encoder = new TextEncoder()
const HEADERS = { "content-type": "text/event-stream" }
const REQUEST = {
  conversationId: null,
  message: "Satışlar nasıl?",
  locale: "tr" as const,
  turnId: "6f1c2a5e-8d4b-4c3a-9e2f-1a2b3c4d5e6f",
}
const DONE = {
  conversation: { id: "c1", title: "Satışlar", created_at: "x", updated_at: "x" },
  user_message: { id: "m1", role: "user", created_at: "x", blocks: [{ type: "text", text: "a" }] },
  message: {
    id: "m2",
    role: "assistant",
    created_at: "x",
    blocks: [{ type: "text", text: "b" }],
    suggestions: ["Geçen ay?", 7, ""],
  },
}
const sse = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`

/** A stream the test feeds by hand; aborted, it fails as a real fetch's body does. */
function handFed() {
  let push: (chunk: string) => void = () => undefined
  let fail: () => void = () => undefined
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      push = (chunk) => {
        controller.enqueue(encoder.encode(chunk))
      }
      fail = () => {
        controller.error(new DOMException("aborted", "AbortError"))
      }
    },
  })
  return {
    response: new Response(body, { headers: HEADERS }),
    push: (chunk: string) => {
      push(chunk)
    },
    fail: () => {
      fail()
    },
  }
}

describe("the chat turn's stream", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("reads an event's name and data; a comment is none", () => {
    expect(eventOf('event: step\ndata: {"kind":"thinking"}')).toEqual({
      name: "step",
      data: { kind: "thinking" },
    })
    expect(eventOf(": keep-alive")).toBeNull()
    expect(eventOf("event: done\ndata: {broken")).toEqual({ name: "done", data: null })
  })

  it("passes the steps on, split anywhere, and answers with `done`", async () => {
    const whole =
      sse("step", { kind: "tool", tool: "sales_report", label: "Okunuyor…" }) + sse("done", DONE)
    const middle = Math.floor(whole.length / 2)
    fetchMock.mockResolvedValueOnce(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(whole.slice(0, middle)))
            controller.enqueue(encoder.encode(whole.slice(middle)))
            controller.close()
          },
        }),
        { headers: HEADERS }
      )
    )
    const steps: ChatStep[] = []
    const answer = await streamChatTurn(REQUEST, (step) => steps.push(step))
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/admin/ai/chat/turns/stream")
    expect(steps).toEqual([{ kind: "tool", tool: "sales_report", label: "Okunuyor…" }])
    expect(answer.message.suggestions).toEqual(["Geçen ay?"])
  })

  it("asks the plain route when the stream cannot be had before any event", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("network"))
      .mockResolvedValueOnce({ ok: true, status: 200, json: () => Promise.resolve(DONE) })
    const answer = await sendChatTurn(REQUEST, () => undefined)
    expect(fetchMock.mock.calls.map((call: unknown[]) => call[0])).toEqual([
      "/admin/ai/chat/turns/stream",
      "/admin/ai/chat/turns",
    ])
    expect(answer.conversation.id).toBe("c1")
  })

  it("does not ask again once the stream was heard, nor after a refusal of the guards", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(sse("step", { kind: "thinking", label: "Düşünüyor…" }), { headers: HEADERS })
    )
    await expect(sendChatTurn(REQUEST, () => undefined)).rejects.toThrow("stream ended early")
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 429,
      statusText: "",
      headers: new Headers({ "retry-after": "12" }),
      json: () => Promise.resolve({ code: "ai.assistant_rate_limited", message: "x" }),
    })
    await expect(sendChatTurn(REQUEST, () => undefined)).rejects.toMatchObject({
      status: 429,
      code: "ai.assistant_rate_limited",
      retryAfter: 12,
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("waits again at each event, and gives up after the cap whatever comes", async () => {
    vi.useFakeTimers()
    const fed = handFed()
    fetchMock.mockImplementationOnce((_: string, init: { signal: AbortSignal }) => {
      init.signal.addEventListener("abort", () => {
        fed.fail()
      })
      return Promise.resolve(fed.response)
    })
    let settled = false
    const failure = streamChatTurn(REQUEST, () => undefined).catch((error: unknown) => {
      settled = true
      return error
    })
    // An event every minute: past the 90 seconds a silent turn gets, still waiting
    for (let minute = 1; minute <= 2; minute++) {
      await vi.advanceTimersByTimeAsync(60_000)
      fed.push(sse("step", { kind: "thinking", label: "Düşünüyor…" }))
    }
    // 150 seconds in: a silent turn would have been given up on at 90
    await vi.advanceTimersByTimeAsync(30_000)
    expect(settled).toBe(false)
    // The cap, though events go on
    fed.push(sse("step", { kind: "thinking", label: "Düşünüyor…" }))
    await vi.advanceTimersByTimeAsync(TURN_HARD_CAP_MS - 150_000)
    expect(await failure).toBeInstanceOf(ChatTimeoutError)
  })

  it("takes the server's keep-alive as a sign of life, under the same cap", async () => {
    vi.useFakeTimers()
    const fed = handFed()
    fetchMock.mockImplementationOnce((_: string, init: { signal: AbortSignal }) => {
      init.signal.addEventListener("abort", () => {
        fed.fail()
      })
      return Promise.resolve(fed.response)
    })
    let settled = false
    const failure = streamChatTurn(REQUEST, () => undefined).catch((error: unknown) => {
      settled = true
      return error
    })
    // A long tool: no event, only the comment every 15 seconds, past the 90 seconds
    for (let tick = 1; tick <= 7; tick++) {
      await vi.advanceTimersByTimeAsync(15_000)
      fed.push(": keep-alive\n\n")
    }
    expect(settled).toBe(false)
    // 105 seconds in, the comments going on: the cap still ends it
    for (let tick = 8; tick <= 11; tick++) {
      await vi.advanceTimersByTimeAsync(15_000)
      fed.push(": keep-alive\n\n")
    }
    await vi.advanceTimersByTimeAsync(TURN_HARD_CAP_MS - 165_000 - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await failure).toBeInstanceOf(ChatTimeoutError)
  })

  it("sends the turn's id with the body", async () => {
    fetchMock.mockResolvedValueOnce(new Response(sse("done", DONE), { headers: HEADERS }))
    await sendChatTurn(REQUEST, () => undefined)
    const body = JSON.parse((fetchMock.mock.calls[0]?.[1] as { body: string }).body) as unknown
    expect(body).toMatchObject({ turn_id: REQUEST.turnId })
  })
})
