import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { z } from "zod"
import { tenantCallerOf } from "./tenant-api"

/**
 * A support desk route's signer and body (adr/0061 Ek "Destek talepleri"):
 * the shop the guard verified, never one named in the body, and the body
 * held to the contract's strict schema (`support.invalid` otherwise). Null:
 * the refusal is answered.
 */
export function supportCaller<T extends z.ZodType>(
  req: MedusaRequest,
  res: MedusaResponse,
  schema: T,
  input: unknown
): { tenantId: string; body: z.infer<T> } | null {
  res.setHeader("Cache-Control", "no-store")
  const caller = tenantCallerOf(req)
  if (!caller) {
    // The guard always runs first; this is the closed default if it ever did not
    res.status(401).json({ type: "unauthorized", message: "signature.invalid" })
    return null
  }
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    res.status(400).json({ type: "invalid_data", message: "support.invalid" })
    return null
  }
  return { tenantId: caller.tenantId, body: parsed.data }
}

/**
 * The support desk's refusals the shop's panel and staff act on, by
 * status: its limits, a closed request, a full thread (409); an image of
 * the wrong type, too large, too many, or one that is not the sender's
 * own pending upload (400). Medusa's error handler words every 409 its own
 * way (an idempotency hint), so the routes say these keys themselves, as
 * the AI credits' do (ai-conflicts.ts). Fixed words, never input.
 */
const SUPPORT_REFUSAL_STATUS: Readonly<Record<string, number>> = {
  "support.too_many_open": 409,
  "support.daily_limit": 409,
  "support.closed": 409,
  "support.thread_full": 409,
  "support.attachments_full": 409,
  "support.attachments_pending_full": 409,
  "support.attachment_type": 400,
  "support.attachment_too_large": 400,
  "support.attachments_too_many": 400,
  "support.attachment_unknown": 400,
  // Security review M1: two images drawn at a time; the next one tries again shortly
  "support.busy": 503,
}

/**
 * `run`'s result; or, when it throws one of the support desk's refusals,
 * its status saying its key and `undefined` (the route has answered). Any
 * other error goes on to the error handler.
 */
export async function answeringSupportConflicts<T>(
  res: MedusaResponse,
  run: () => Promise<T>
): Promise<T | undefined> {
  try {
    return await run()
  } catch (error) {
    const message = (error as { message?: unknown } | null)?.message
    const status = typeof message === "string" ? SUPPORT_REFUSAL_STATUS[message] : undefined
    if (typeof message === "string" && status !== undefined) {
      if (status === 503) {
        res.setHeader("Retry-After", "2")
      }
      res.status(status).json({
        type: status === 409 ? "conflict" : status === 503 ? "unavailable" : "invalid_data",
        message,
      })
      return undefined
    }
    throw error
  }
}
