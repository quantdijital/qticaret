import type { MedusaContainer } from "@medusajs/framework/types"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { istanbulDateTime, signInEmailOf, signInLockGuard } from "@qticaret/server-kit"
import type { LockedEvent, SignInIdentity } from "@qticaret/server-kit"
import { errorSummary, logger } from "../../lib/logging"
import { signInIdentity, signInLockStore, staffLoginOf } from "../../lib/staff/sign-in-lock"
import { AUDIT_LOG_MODULE } from "../../modules/audit-log"
import type AuditLogModuleService from "../../modules/audit-log/service"
import { sendMessageWorkflow } from "../../workflows/messaging/send-message"
import { rejectRequest } from "./reject"

/**
 * The staff sign-in lockout (adr/0091 Ek 2026-12-02 §4.3, docs/04): ten
 * failed sign-ins for one address from anywhere cost nothing; each after
 * locks it for 1, 5, then 30 minutes. Mounted on `POST
 * /auth/user/emailpass` after Turnstile and the proof of work (fraud-
 * routes.ts), so a try they send back is counted once, and before Medusa
 * reads the password. Policy and flow: @qticaret/server-kit `sign-in-lock`.
 * Logs name the address's keyed hash, or the login's id; never the address.
 */

/** The guard's clock; a test moves it past a lock. */
export const signInLockClock = { now: (): number => Date.now() }

async function audit(
  container: MedusaContainer,
  action: string,
  identityId: string,
  changes: Record<string, unknown>
): Promise<void> {
  await container.resolve<AuditLogModuleService>(AUDIT_LOG_MODULE).record({
    kind: "system",
    action,
    actor_type: "system",
    resource_type: "auth_identity",
    resource_id: identityId,
    changes,
  })
}

const warnFailed = (event: string) => (error: unknown) => {
  logger.warn({ event, err: errorSummary(error) })
}

// Recorded only for a login that exists: a lock on any other address is a log line
async function recordLocked(container: MedusaContainer, event: LockedEvent): Promise<void> {
  const login = await staffLoginOf(container, event.identity.email)
  if (login) {
    await audit(container, "staff.sign_in_locked", login.identityId, {
      minutes: event.minutes,
      failures: event.failures,
    })
  }
}

/** The login's owner told once a day (staff.sign_in_locked); nobody for an address without one. */
async function tellOwner(container: MedusaContainer, event: LockedEvent): Promise<void> {
  const login = await staffLoginOf(container, event.identity.email)
  if (!login?.userId) {
    return
  }
  await sendMessageWorkflow(container).run({
    input: {
      template: "staff.sign_in_locked",
      resource_id: login.userId,
      key: String(event.at),
      extra: { at: istanbulDateTime(event.at), minutes: String(event.minutes) },
    },
  })
  logger.info({ event: "auth.sign_in_lock_notice", identity: login.identityId })
}

async function recordUnlocked(
  container: MedusaContainer,
  identity: SignInIdentity,
  failures: number
): Promise<void> {
  const login = await staffLoginOf(container, identity.email)
  logger.info({
    event: "auth.sign_in_unlocked",
    ...(login ? { identity: login.identityId } : { key: identity.key }),
    failures,
  })
  if (login) {
    await audit(container, "staff.sign_in_unlocked", login.identityId, { failures })
  }
}

/** The guard on one emailpass sign-in route; `message` is the key its refusal answers. */
const guardAnswering = (message: string) =>
  signInLockGuard<MedusaRequest, MedusaResponse>({
    store: signInLockStore,
    identity: (req) => {
      const email = signInEmailOf(req.body)
      return email ? signInIdentity(email) : null
    },
    refuse: (req, res, seconds) => {
      const minutes = String(Math.ceil(seconds / 60))
      res.setHeader("Retry-After", String(seconds))
      rejectRequest(
        req,
        res,
        429,
        {
          type: "too_many_requests",
          message,
          values: { minutes },
          retry_after: seconds,
        },
        "sign_in_lockout"
      )
    },
    onLocked: (req, event) => {
      logger.warn({
        event: "auth.sign_in_locked",
        key: event.identity.key,
        minutes: event.minutes,
        failures: event.failures,
      })
      recordLocked(req.scope, event).catch(warnFailed("auth.sign_in_lock_audit_failed"))
    },
    notify: (req, event) => {
      tellOwner(req.scope, event).catch(warnFailed("auth.sign_in_lock_notice_failed"))
    },
    onUnlocked: (req, identity, failures) => {
      recordUnlocked(req.scope, identity, failures).catch(
        warnFailed("auth.sign_in_lock_audit_failed")
      )
    },
    onError: (_req, error) => {
      logger.error({ event: "auth.sign_in_lock_failed", err: errorSummary(error) })
    },
    now: () => signInLockClock.now(),
  })

/** `POST /auth/user/emailpass`: the panel says how many minutes to wait. */
export const guardStaffSignIn = guardAnswering("staff.sign_in_lockout")

/**
 * `POST /auth/customer/emailpass` under the same key (security review H1): an
 * address has one emailpass login whatever its account kinds, so a shopper's
 * sign-in checks a staff member's password too and would answer around the
 * lock. Its refusal is the storefront's own "too many tries".
 */
export const guardCustomerSignIn = guardAnswering("errors.too_many_requests")
