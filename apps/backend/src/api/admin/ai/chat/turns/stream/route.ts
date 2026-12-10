import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listenProgress, newProgressId, stepEvent } from "../../../../../../lib/ai/chat/progress"
import { streamedErrorOf } from "../../../../../http/error-handler"
import { ensureRequestId } from "../../../../../http/request-id"
import { answerChatTurn, refuseRepeat, repeatOf } from "../../turn"
import type { AdminPostChatTurnType } from "../../validators"

/** A comment line this often, so no proxy between takes a long tool for a dead connection. */
export const HEARTBEAT_MS = 15_000

/**
 * POST /admin/ai/chat/turns/stream (adr/0093 Ek 2026-12-03): the same
 * turn as `POST …/turns`, behind the same guards (the route's middleware
 * entry is the plain route's), answered as `text/event-stream`:
 * - `step` `{ kind, tool?, label, done? }` when the model is asked or a
 *   tool starts; the words are the server's own, from a closed map;
 * - `done` with the plain route's JSON, once the reply has passed the
 *   gate whole (its words are never sent piece by piece);
 * - `error` with the plain route's error body, its `http_status` and,
 *   when the plain route would send `Retry-After`, `retry_after` (seconds);
 * a `turn_id` sent before is the plain route's 409, before the stream opens.
 * The steps are heard through an id made here (`progress.ts`), never one
 * the client sent, and the listener goes when the request ends. A person
 * who leaves does not stop the turn: it is answered, kept and charged as
 * the plain route's would be, and read back from the conversation.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostChatTurnType>,
  res: MedusaResponse
): Promise<void> {
  // A repeat is refused before the stream opens: a plain 409, as the plain route's
  const repeat = await repeatOf(req)
  if (repeat !== null) {
    refuseRepeat(req, res, repeat)
    return
  }
  const requestId = ensureRequestId(req, res)
  const locale = req.validatedBody.locale ?? "tr"
  let open = true
  const send = (chunk: string) => {
    if (open && !res.writableEnded && !res.destroyed) {
      res.write(chunk)
    }
  }
  const event = (name: "step" | "done" | "error", data: unknown) => {
    send(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
  }
  const closed = () => {
    open = false
  }
  res.on("close", closed)
  res.status(200)
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8")
  res.setHeader("Cache-Control", "no-store")
  // nginx passes each event on as it comes instead of holding the answer
  res.setHeader("X-Accel-Buffering", "no")
  res.flushHeaders()
  const progressId = newProgressId()
  const stop = listenProgress(progressId, (step) => {
    event("step", stepEvent(step, locale))
  })
  const heartbeat = setInterval(() => {
    send(": keep-alive\n\n")
  }, HEARTBEAT_MS)
  try {
    event("done", await answerChatTurn(req, progressId))
  } catch (error) {
    event("error", streamedErrorOf(error, req, requestId))
  } finally {
    clearInterval(heartbeat)
    stop()
    res.off("close", closed)
    if (!res.writableEnded && !res.destroyed) {
      res.end()
    }
  }
}
