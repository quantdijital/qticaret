import { aiFailureOf } from "@/features/ai/api/suggestions"
import { retryAfterSeconds } from "@/lib/errors"
import {
  BASE,
  ChatTimeoutError,
  TURN_HARD_CAP_MS,
  TURN_TIMEOUT_MS,
  postChatTurn,
  turnAnswerOf,
  turnBodyOf,
} from "./chat"
import type { ChatTurnRequest } from "./chat"
import { stepOf } from "./read"
import type { ChatStep, ChatTurnAnswer } from "./types"
import { apiFetch } from "@/lib/connection"

/**
 * A turn with its live steps (`POST /admin/ai/chat/turns/stream`,
 * adr/0093 Ek 2026-12-03): `step` events while the model works, then
 * `done` with the plain route's answer or `error` with its error body.
 * The reply's words come whole in `done`, never piece by piece. Given up
 * on after `TURN_TIMEOUT_MS` with nothing heard (the wait starts again at
 * each event or keep-alive) or `TURN_HARD_CAP_MS` in all. When the stream cannot be had
 * before any event (no connection, a proxy that answers otherwise), the
 * plain route is asked instead.
 */

/** The stream could not be had before any event: the plain route is asked instead. */
export class StreamUnavailable extends Error {
  constructor() {
    super("chat: stream unavailable")
    this.name = "StreamUnavailable"
  }
}

interface StreamEvent {
  name: string
  data: unknown
}

/** One event's lines; null for a comment (the server's keep-alive) or an empty one. */
export function eventOf(raw: string): StreamEvent | null {
  let name = "message"
  const data: string[] = []
  for (const line of raw.split("\n")) {
    if (line.startsWith("event:")) {
      name = line.slice(6).trim()
    } else if (line.startsWith("data:")) {
      data.push(line.slice(5).replace(/^ /, ""))
    }
  }
  if (data.length === 0) {
    return null
  }
  try {
    return { name, data: JSON.parse(data.join("\n")) as unknown }
  } catch {
    return { name, data: null }
  }
}

const bagOf = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null

export async function streamChatTurn(
  request: ChatTurnRequest,
  onStep: (step: ChatStep) => void
): Promise<ChatTurnAnswer> {
  const abort = new AbortController()
  // An object, as the timers set it: read after an await, never narrowed to its first value
  const state = { timedOut: false }
  const giveUp = () => {
    state.timedOut = true
    abort.abort()
  }
  let idle = setTimeout(giveUp, TURN_TIMEOUT_MS)
  const cap = setTimeout(giveUp, TURN_HARD_CAP_MS)
  let heard = 0
  try {
    let response: Response
    try {
      response = await apiFetch(`${BASE}/turns/stream`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify(turnBodyOf(request)),
        signal: abort.signal,
      })
    } catch (failure) {
      if (state.timedOut) {
        throw failure
      }
      throw new StreamUnavailable()
    }
    if (!response.ok) {
      // Refused by the route's guards (the flag, the budget, the body): as the plain route's
      const data = bagOf(await response.json().catch(() => null))
      const wait = retryAfterSeconds(response.headers.get("retry-after"))
      throw aiFailureOf(
        response.status,
        wait === null ? data : { ...data, retry_after: wait },
        response.statusText
      )
    }
    const kind = response.headers.get("content-type") ?? ""
    if (!kind.includes("text/event-stream") || response.body === null) {
      throw new StreamUnavailable()
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    for (;;) {
      const { value, done } = await reader.read()
      if (done) {
        break
      }
      // Anything heard keeps the turn alive: an event, or the server's keep-alive comment
      clearTimeout(idle)
      idle = setTimeout(giveUp, TURN_TIMEOUT_MS)
      buffer += decoder.decode(value, { stream: true })
      for (let end = buffer.indexOf("\n\n"); end !== -1; end = buffer.indexOf("\n\n")) {
        const event = eventOf(buffer.slice(0, end))
        buffer = buffer.slice(end + 2)
        if (event === null) {
          continue
        }
        heard += 1
        if (event.name === "done") {
          void reader.cancel().catch(() => undefined)
          return turnAnswerOf(event.data)
        }
        if (event.name === "error") {
          const body = bagOf(event.data)
          const status = body?.["http_status"]
          throw aiFailureOf(typeof status === "number" ? status : 500, body)
        }
        if (event.name === "step") {
          const step = stepOf(event.data)
          if (step !== null) {
            onStep(step)
          }
        }
      }
    }
    throw heard === 0 ? new StreamUnavailable() : new Error("chat: stream ended early")
  } catch (failure) {
    throw state.timedOut ? new ChatTimeoutError() : failure
  } finally {
    clearTimeout(idle)
    clearTimeout(cap)
  }
}

/** A turn streamed, or asked on the plain route when the stream cannot be had. */
export async function sendChatTurn(
  request: ChatTurnRequest,
  onStep: (step: ChatStep) => void
): Promise<ChatTurnAnswer> {
  try {
    return await streamChatTurn(request, onStep)
  } catch (failure) {
    if (failure instanceof StreamUnavailable) {
      return postChatTurn(request)
    }
    throw failure
  }
}
