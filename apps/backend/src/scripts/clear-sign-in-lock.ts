import type { ExecArgs } from "@medusajs/framework/types"
import { logger } from "../lib/logging"
import { sharedSignInLockStore, signInIdentity, staffLoginOf } from "../lib/staff/sign-in-lock"
import { AUDIT_LOG_MODULE } from "../modules/audit-log"
import type AuditLogModuleService from "../modules/audit-log/service"

/**
 * Lifts a staff sign-in lock from the server's shell (`medusa exec
 * ./src/scripts/clear-sign-in-lock.ts <email>`; adr/0091 Ek 2026-12-02
 * §4.3): the owner locked out by someone failing on purpose, who cannot
 * wait for it to pass. The count starts over; the day's notice is not sent
 * again. Works for any address (the lock does not know whether it has a
 * login); recorded as the system's when it has one.
 */
export default async function clearSignInLock({ container, args }: ExecArgs) {
  const email = (args[0] ?? "").trim().toLowerCase()
  if (!email) {
    throw new Error("clear-sign-in-lock: give the login's e-mail")
  }
  const shared = sharedSignInLockStore()
  if (!shared) {
    throw new Error(
      "clear-sign-in-lock: REDIS_URL is not set; the locks live in the server's memory"
    )
  }
  const identity = signInIdentity(email)
  const failures = await shared.store.clear(identity.key).finally(shared.close)
  const login = await staffLoginOf(container, identity.email)
  if (login) {
    await container.resolve<AuditLogModuleService>(AUDIT_LOG_MODULE).record({
      kind: "system",
      action: "staff.sign_in_lock_cleared",
      actor_type: "system",
      resource_type: "auth_identity",
      resource_id: login.identityId,
      changes: { failures },
    })
  }
  logger.info({
    event: "auth.sign_in_lock_cleared",
    ...(login ? { identity: login.identityId } : { key: identity.key }),
    failures,
  })
}
