import type { ExecArgs } from "@medusajs/framework/types"
import { signInIdentity, redisSignInLockStore } from "../lib/staff/sign-in-lock"
import { CP_AUDIT_MODULE } from "../modules/cp-audit"
import type CpAuditModuleService from "../modules/cp-audit/service"
import { keyed } from "../api/http/caller"

/**
 * Lifts a staff sign-in lock from the server's shell (adr/0091 Ek
 * 2026-12-02 §4.3): a member locked out by someone failing on purpose, who
 * cannot wait for it to pass. The count starts over; the day's notice is
 * not sent again. Recorded as the system's, under the sign-in rows' keyed
 * name for the address.
 *
 * `pnpm --filter control-plane cp:clear-sign-in-lock user=<e-mail>`
 */
export default async function clearSignInLock({ container, args }: ExecArgs) {
  const email = (args.find((arg) => arg.startsWith("user="))?.slice("user=".length) ?? "")
    .trim()
    .toLowerCase()
  if (!email) {
    throw new Error("cp:clear-sign-in-lock: give user=<e-mail>")
  }
  const shared = redisSignInLockStore(() => {
    process.stderr.write("cp:clear-sign-in-lock: Redis is not answering\n")
  })
  if (!shared) {
    throw new Error(
      "cp:clear-sign-in-lock: REDIS_URL is not set; the locks live in the server's memory"
    )
  }
  const failures = await shared.store.clear(signInIdentity(email).key).finally(shared.close)
  await container.resolve<CpAuditModuleService>(CP_AUDIT_MODULE).record({
    kind: "system",
    action: "cp.auth.sign_in_lock_cleared",
    actor_type: "system",
    resource_type: "cp_login",
    resource_id: keyed("cp_audit_email", email, 24),
    changes: { failures },
  })
  process.stdout.write(`cp:clear-sign-in-lock: cleared (${String(failures)} attempt(s) counted)\n`)
}
