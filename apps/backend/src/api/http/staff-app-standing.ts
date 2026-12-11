import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { STAFF_ROLES_MODULE } from "../../modules/staff-roles"
import type StaffRolesModuleService from "../../modules/staff-roles/service"
import { PASSWORD_CHANGED_AT, heldPasswordChange, holdPasswordChange } from "./password-epoch-cache"

/**
 * Whether a staff app session, or the sign-in about to open one, still
 * stands (adr/0094 Ek 2026-12-11; security review of PR #735, O2 and D2):
 * its login still exists and its credentials were proved no earlier than
 * the password's last change; where a new token is minted, the member
 * also still has a role. Defense in depth behind the revocations: an end
 * that failed does not keep a session alive. A read that fails is thrown,
 * so the caller refuses (fails closed), unlike the Store's sign-in check.
 */

type Container = Pick<MedusaContainer, "resolve">

export type Standing = "ok" | "identity_missing" | "password_changed" | "not_staff"

const secondsOf = (value: unknown): number | null => {
  const seconds = typeof value === "string" ? Math.floor(new Date(value).getTime() / 1000) : NaN
  return Number.isFinite(seconds) ? seconds : null
}

/**
 * When the identity's password last changed (seconds), null for never,
 * undefined when the identity is gone. `fresh` skips the few seconds'
 * hold (`password-epoch-cache`) where a new token is about to be minted.
 */
export async function passwordChangedAtOf(
  container: Container,
  identityId: string,
  options: { fresh?: boolean } = {}
): Promise<number | null | undefined> {
  if (!options.fresh) {
    const held = heldPasswordChange(identityId)
    if (held !== undefined) {
      return held
    }
  }
  const [identity] = await container
    .resolve(Modules.AUTH)
    .listAuthIdentities({ id: [identityId] }, { select: ["id", "app_metadata"], take: 1 })
  if (!identity) {
    return undefined
  }
  const at = secondsOf(identity.app_metadata?.[PASSWORD_CHANGED_AT])
  holdPasswordChange(identityId, at)
  return at
}

/**
 * The login exists and was proved at `provedAt` (seconds) or after its
 * password last changed. Seconds are compared: a proof of the same second
 * as the change is the new password's.
 */
export async function credentialsStanding(
  container: Container,
  input: { identityId: string; provedAt: number; fresh?: boolean }
): Promise<Standing> {
  const changed = await passwordChangedAtOf(container, input.identityId, {
    fresh: input.fresh ?? false,
  })
  if (changed === undefined) {
    return "identity_missing"
  }
  return changed !== null && input.provedAt < changed ? "password_changed" : "ok"
}

/** `credentialsStanding` read afresh, then the member's role: what minting a token asks. */
export async function staffStanding(
  container: Container,
  input: { userId: string; identityId: string; provedAt: number }
): Promise<Standing> {
  const credentials = await credentialsStanding(container, { ...input, fresh: true })
  if (credentials !== "ok") {
    return credentials
  }
  const role = await container
    .resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
    .roleOf(input.userId)
  return role === null ? "not_staff" : "ok"
}

/** A time (a session's `opened_at`) in whole seconds, as tokens count. */
export const secondsAt = (at: Date | string): number => Math.floor(new Date(at).getTime() / 1000)
