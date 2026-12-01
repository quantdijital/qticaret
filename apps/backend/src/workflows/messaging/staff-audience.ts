import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { visibleTriggers } from "../../lib/notifications/access"
import type { StaffRole } from "../../lib/staff/permissions"
import { STAFF_ROLES_MODULE } from "../../modules/staff-roles"
import type StaffRolesModuleService from "../../modules/staff-roles/service"

/**
 * Who of the alert addresses (Settings > Notifications) may read an alert
 * of a closed kind by e-mail: the same rule as the bell (lib/notifications/
 * access.ts `visibleTriggers`; security review D4 of #640). An address is a
 * staff member's when a user has it; one that is nobody's, or whose user has
 * no role, gets nothing: fail closed, as the bell.
 */

export interface StaffRecipient {
  email: string
  role: StaffRole
}

/** The pure rule: each address with its user's role, kept when that role sees `trigger`. */
export function audienceOf(
  emails: readonly string[],
  users: readonly { id: string; email: string | null }[],
  roles: ReadonlyMap<string, StaffRole>,
  trigger: string
): StaffRecipient[] {
  const roleByEmail = new Map<string, StaffRole>()
  for (const user of users) {
    const role = user.email ? roles.get(user.id) : undefined
    if (user.email && role) {
      roleByEmail.set(user.email.toLowerCase(), role)
    }
  }
  return emails.flatMap((email) => {
    const role = roleByEmail.get(email.toLowerCase())
    if (!role) {
      return []
    }
    const visible = visibleTriggers(role)
    return visible === null || visible.includes(trigger) ? [{ email, role }] : []
  })
}

/** The addresses' users and roles read, then `audienceOf`. */
export async function staffAudience(
  container: Pick<MedusaContainer, "resolve">,
  emails: readonly string[],
  trigger: string
): Promise<StaffRecipient[]> {
  if (emails.length === 0) {
    return []
  }
  const variants = [...new Set(emails.flatMap((email) => [email, email.toLowerCase()]))]
  const users = await container
    .resolve(Modules.USER)
    .listUsers({ email: variants }, { select: ["id", "email"], take: null })
  const roles = await container
    .resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
    .rolesOf(users.map((user) => user.id))
  return audienceOf(emails, users, roles, trigger)
}
