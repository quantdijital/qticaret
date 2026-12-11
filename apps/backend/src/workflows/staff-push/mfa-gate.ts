import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { staffMfaPolicy } from "../../lib/staff"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type { SecuritySettings } from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { mfaOnFor } from "../staff/mfa"

type Container = Pick<MedusaContainer, "resolve">

/**
 * When the shop requires staff 2FA (the environment can ask it and the
 * owner's `security.staff_mfa_required` is on, as api/http/staff-guard.ts
 * decides), which of these members have set it up: an enabled factor on
 * their login. Null when the shop does not require it. A member without
 * it reaches nothing in the panel, so their devices get no push either
 * (security review B2, PR #731; lib/staff-push/recipients.ts).
 */
export async function mfaEnrolledOf(
  container: Container,
  userIds: readonly string[]
): Promise<Set<string> | null> {
  if (staffMfaPolicy() !== "required") {
    return null
  }
  const security = (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("security")) as unknown as SecuritySettings
  if (!security.staff_mfa_required) {
    return null
  }
  if (userIds.length === 0) {
    return new Set()
  }
  const users = await container
    .resolve(Modules.USER)
    .listUsers({ id: [...userIds] }, { select: ["id", "email"], take: userIds.length })
  const on = await mfaOnFor(
    container,
    users.map((user) => user.email)
  )
  return new Set(users.filter((user) => on.has(user.email.toLowerCase())).map((user) => user.id))
}
