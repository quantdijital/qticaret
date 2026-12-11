import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { hashPii, parseKey } from "@qticaret/server-kit"
import { parseEnv } from "../../lib/env"
import { errorSummary, logger } from "../../lib/logging"
import { appSessionOf } from "../../lib/staff/app-session/tokens"
import { reauthWindowStore } from "../../lib/staff/reauth-window"
import type { ReauthWindowStore, WindowKind } from "../../lib/staff/reauth-window"
import { currentStaffSession } from "./staff-sessions"

/**
 * The step-up window as a request sees it (adr/0040 Ek 2026-12-07). It
 * belongs to the panel session making the request, and only to one
 * signed in as the member the request acts for: a bearer request, or one
 * with any credential beside its cookie, has none (`currentStaffSession`),
 * so it is asked every time. The session id is stored as a keyed hash.
 *
 * The staff app's token is the exception (adr/0094 Ek 2026-12-11 §4): it
 * names its app session in a signed claim, lives a quarter hour and its
 * session is checked on every request (`guardAppSession`), so its window
 * is bound to that session, four hours long. A plain Medusa bearer still
 * has none.
 */

let hashKey: Buffer | undefined
const sessionKey = (sid: string): string => {
  hashKey ??= parseKey(parseEnv().PII_HASH_KEY, "PII_HASH_KEY")
  return hashPii(sid, hashKey, "reauth-window").slice(0, 32)
}

const actorOf = (req: MedusaRequest) => (req as Partial<AuthenticatedMedusaRequest>).auth_context

export interface WindowBinding {
  userId: string
  session: string
  kind: WindowKind
}

/** The member and session key a window is kept under; null when the request has no session. */
export function windowBindingOf(req: MedusaRequest): WindowBinding | null {
  const actor = actorOf(req)
  if (actor?.actor_type !== "user" || !actor.actor_id) {
    return null
  }
  const current = currentStaffSession(req)
  if (current) {
    return current.userId === actor.actor_id
      ? { userId: current.userId, session: sessionKey(current.sid), kind: "web" }
      : null
  }
  // Medusa's verified token: its claims are the auth context, the app session one of them
  const appSession = appSessionOf(actor as unknown as Record<string, unknown>)
  return appSession
    ? { userId: actor.actor_id, session: sessionKey(`app:${appSession}`), kind: "app" }
    : null
}

/** Whether the request's session proved itself within its window (web 15 min, app 4 h). */
export async function windowOpen(
  req: MedusaRequest,
  store?: ReauthWindowStore,
  now: number = Date.now()
): Promise<boolean> {
  const binding = windowBindingOf(req)
  if (!binding) {
    return false
  }
  try {
    const windows = store ?? reauthWindowStore()
    const [entry, epoch] = await Promise.all([
      windows.entry(binding.userId, binding.session, binding.kind),
      windows.epoch(binding.userId),
    ])
    // A proof begun at or before the member's windows were all closed opens nothing (L3)
    return entry !== null && entry.until > now && (epoch === null || entry.provedAt > epoch)
  } catch (error) {
    // Unreadable: the proof is asked, as without a window
    logger.warn({ event: "staff.reauth_window_unreadable", err: errorSummary(error) })
    return false
  }
}

/**
 * Opens the session's window for a proof that started at `provedAt` (read
 * before the proof was checked), for its length from then (a quarter
 * hour, four hours for the app); nothing for a request without a session.
 */
export async function openWindow(
  req: MedusaRequest,
  provedAt: number,
  store?: ReauthWindowStore
): Promise<void> {
  const binding = windowBindingOf(req)
  if (!binding) {
    return
  }
  await (store ?? reauthWindowStore())
    .grant(binding.userId, binding.session, provedAt, binding.kind)
    .catch((error: unknown) => {
      logger.warn({ event: "staff.reauth_window_unsaved", err: errorSummary(error) })
    })
}

/**
 * Closes every window of the member: their password, 2FA or role
 * changed, or they left the team. A failure is logged, never thrown, as
 * the change itself has been made.
 */
export async function endReauthWindows(
  userId: string,
  store: ReauthWindowStore = reauthWindowStore()
): Promise<void> {
  await store.endAll(userId).catch((error: unknown) => {
    logger.warn({ event: "staff.reauth_window_end_failed", err: errorSummary(error) })
  })
}

/** A sign-out closes its session's window (read before Medusa destroys the session). */
export function endSessionWindow(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  // The session's own sign-in: Medusa's sign-out route reads no auth context
  const current = currentStaffSession(req)
  if (current) {
    reauthWindowStore()
      .endSession(current.userId, sessionKey(current.sid))
      .catch((error: unknown) => {
        logger.warn({ event: "staff.reauth_window_end_failed", err: errorSummary(error) })
      })
  }
  next()
}

/**
 * The acting member's windows close before their 2FA is turned on or off:
 * before, not after, so no request of theirs slips in between the answer
 * and the closing. A change that then fails only costs them a new proof.
 */
export async function endOwnWindows(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const actor = actorOf(req)
  if (actor?.actor_type === "user" && actor.actor_id) {
    await endReauthWindows(actor.actor_id)
  }
  next()
}
