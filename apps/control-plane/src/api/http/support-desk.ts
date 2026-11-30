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
