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
 * The support desk's conflicts the shop's panel and staff act on: its
 * limits, a closed request, a full thread. Medusa's error handler words
 * every 409 its own way (an idempotency hint), so the routes say these keys
 * themselves, as the AI credits' do (ai-conflicts.ts). Fixed words, never input.
 */
const SUPPORT_CONFLICT_KEYS: ReadonlySet<string> = new Set([
  "support.too_many_open",
  "support.daily_limit",
  "support.closed",
  "support.thread_full",
])

/**
 * `run`'s result; or, when it throws one of the support desk's conflicts,
 * a 409 saying its key and `undefined` (the route has answered). Any other
 * error goes on to the error handler.
 */
export async function answeringSupportConflicts<T>(
  res: MedusaResponse,
  run: () => Promise<T>
): Promise<T | undefined> {
  try {
    return await run()
  } catch (error) {
    const message = (error as { message?: unknown } | null)?.message
    if (typeof message === "string" && SUPPORT_CONFLICT_KEYS.has(message)) {
      res.status(409).json({ type: "conflict", message })
      return undefined
    }
    throw error
  }
}
