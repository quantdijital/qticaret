import { STAFF_APP_HANDOFF_TTL_MS } from "@qticaret/types/control-plane"

/**
 * The one-time handoff between the entry gate and the chosen shop's
 * sign-in (adr/0094 Ek 2026-12-11b). Choosing a shop restarts the app
 * (`switch.ts`), so the handoff waits in sessionStorage for the fresh
 * start: only the handoff, the shop's code and when it was made; never
 * the password. Read once, for that shop alone, within its minute.
 */

const HANDOFF_KEY = "qticaret.app.handoff.v1"
/** The shop keeps a handoff 60 s; past that it is no use. */
const HANDOFF_TTL_MS = STAFF_APP_HANDOFF_TTL_MS

export interface StashedHandoff {
  handoff: string
  mfaRequired: boolean
}

interface Stored extends StashedHandoff {
  code: string
  at: number
}

export function stashHandoff(
  code: string,
  handoff: string,
  mfaRequired: boolean,
  now = Date.now()
): void {
  const stored: Stored = { code, handoff, mfaRequired, at: now }
  try {
    window.sessionStorage.setItem(HANDOFF_KEY, JSON.stringify(stored))
  } catch {
    // A blocked store: the shop's sign-in asks the password again
  }
}

/** The handoff for this shop if it is still fresh; gone from the store either way. */
export function takeHandoff(code: string, now = Date.now()): StashedHandoff | null {
  let raw: string | null
  try {
    raw = window.sessionStorage.getItem(HANDOFF_KEY)
    window.sessionStorage.removeItem(HANDOFF_KEY)
  } catch {
    return null
  }
  if (!raw) {
    return null
  }
  try {
    const stored = JSON.parse(raw) as Partial<Stored> | null
    const age = now - (typeof stored?.at === "number" ? stored.at : Number.NaN)
    if (
      stored?.code !== code ||
      typeof stored.handoff !== "string" ||
      stored.handoff === "" ||
      !(age >= 0 && age < HANDOFF_TTL_MS)
    ) {
      return null
    }
    return { handoff: stored.handoff, mfaRequired: stored.mfaRequired === true }
  } catch {
    return null
  }
}
