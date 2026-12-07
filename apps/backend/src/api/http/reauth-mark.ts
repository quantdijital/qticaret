import type { MedusaRequest } from "@medusajs/framework/http"

/**
 * How a request behind `requireReauth` passed (adr/0040 Ek 2026-12-07,
 * security review L4): with a proof of its own, or inside the session's
 * step-up window. The audit entries of such actions carry it
 * (`changes.reauth`), so a change made in a window is told apart.
 */
export type ReauthUse = "window" | "proof"

const MARK = Symbol.for("qt.reauth_use")

type Marked = MedusaRequest & { [MARK]?: ReauthUse }

export function markReauth(req: MedusaRequest, use: ReauthUse): void {
  ;(req as Marked)[MARK] = use
}

/** How the request passed its step-up, or undefined when none was asked. */
export const reauthOf = (req: MedusaRequest): ReauthUse | undefined => (req as Marked)[MARK]

/** `{ reauth }` for an audit entry's changes, or nothing. */
export const reauthNote = (req: MedusaRequest): { reauth?: ReauthUse } => {
  const use = reauthOf(req)
  return use ? { reauth: use } : {}
}
