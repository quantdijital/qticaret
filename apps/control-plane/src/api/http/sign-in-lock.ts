import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { codeSummary, signInEmailOf, signInLockGuard } from "@qticaret/server-kit"
import type { LockedEvent, SignInIdentity } from "@qticaret/server-kit"
import { signInLockedEmail } from "../../lib/mail/sign-in-locked"
import { emailTransport } from "../../lib/mail/transport"
import { istanbulDateTime, signInIdentity, signInLockStore } from "../../lib/staff/sign-in-lock"
import { CP_AUDIT_MODULE } from "../../modules/cp-audit"
import type CpAuditModuleService from "../../modules/cp-audit/service"
import { keyed } from "./caller"
import { loggerOf, rejectRequest } from "./request"

/**
 * The staff sign-in lockout (adr/0091 Ek 2026-12-02 §4.3; the shop's rule,
 * @qticaret/server-kit `sign-in-lock`): ten failed sign-ins for one
 * address from anywhere cost nothing; each after locks it for 1, 5, then 30
 * minutes. On `POST /auth/user/emailpass` after the sign-in's audit row
 * (a refusal is recorded too) and before Medusa reads the password. Logs
 * and rows name the address's keyed hash (`auditAuth`'s), never the address.
 */

/** The guard's clock; a test moves it past a lock. */
export const signInLockClock = { now: (): number => Date.now() }

const log = (req: MedusaRequest, level: "info" | "warn" | "error", event: string, data: object) =>
  loggerOf(req)?.[level](`${event} ${JSON.stringify(data)}`)

// The sign-in audit row's own name for the address (audit.ts `auditAuth`)
const auditKey = (identity: SignInIdentity) => keyed("cp_audit_email", identity.email, 24)

async function record(
  req: MedusaRequest,
  action: string,
  identity: SignInIdentity,
  changes: object
) {
  await req.scope.resolve<CpAuditModuleService>(CP_AUDIT_MODULE).record({
    kind: "system",
    action,
    actor_type: "system",
    resource_type: "cp_login",
    resource_id: auditKey(identity),
    changes: { ...changes },
  })
}

/** The member's own address told, when a member has it; nobody for any other address. */
async function tellMember(container: MedusaContainer, event: LockedEvent): Promise<boolean> {
  const [user] = await container
    .resolve(Modules.USER)
    .listUsers({ email: event.identity.email }, { select: ["id"], take: 1 })
  const transport = emailTransport()
  if (!user || !transport) {
    return false
  }
  await transport.send(
    signInLockedEmail(event.identity.email, istanbulDateTime(event.at), event.minutes)
  )
  return true
}

export const guardCpSignIn = signInLockGuard<MedusaRequest, MedusaResponse>({
  store: (req) =>
    signInLockStore((error) => {
      log(req, "error", "cp.sign_in_lock_store_failed", { err: codeSummary(error) })
    }),
  identity: (req) => {
    const email = signInEmailOf(req.body)
    return email ? signInIdentity(email) : null
  },
  refuse: (req, res, seconds) => {
    res.setHeader("Retry-After", String(seconds))
    rejectRequest(
      req,
      res,
      429,
      { type: "too_many_requests", message: "cp.sign_in_lockout", retry_after: seconds },
      "sign_in_locked"
    )
  },
  onLocked: (req, event) => {
    log(req, "warn", "cp.sign_in_locked", {
      key: auditKey(event.identity),
      minutes: event.minutes,
      failures: event.failures,
    })
    record(req, "cp.auth.sign_in_locked", event.identity, {
      minutes: event.minutes,
      failures: event.failures,
    }).catch((error: unknown) => {
      log(req, "error", "cp.audit_write_failed", { err: codeSummary(error) })
    })
  },
  notify: (req, event) => {
    tellMember(req.scope, event)
      .then((sent) => {
        if (sent) {
          log(req, "info", "cp.sign_in_lock_notice", { key: auditKey(event.identity) })
        }
      })
      .catch((error: unknown) => {
        log(req, "warn", "cp.sign_in_lock_notice_failed", { err: codeSummary(error) })
      })
  },
  onUnlocked: (req, identity, failures) => {
    log(req, "info", "cp.sign_in_unlocked", { key: auditKey(identity), failures })
    record(req, "cp.auth.sign_in_unlocked", identity, { failures }).catch((error: unknown) => {
      log(req, "error", "cp.audit_write_failed", { err: codeSummary(error) })
    })
  },
  onError: (req, error) => {
    log(req, "error", "cp.sign_in_lock_failed", { err: codeSummary(error) })
  },
  now: () => signInLockClock.now(),
})
