import { CP_ROUTES } from "../staff/route-table"
import type { CpStaffRole } from "../staff/roles"

/**
 * The platform staff's push groups (adr/0094 Ek 2026-12-11) and who may
 * get each: no rule of its own. Each group follows the route table's row
 * of the panel page it opens (adr/0061 §3.5), so a member gets a push only
 * about what their role may already read there; a change of the table is
 * a change here.
 */
export const CP_PUSH_GROUPS = ["operations", "health", "billing", "support"] as const
export type CpPushGroup = (typeof CP_PUSH_GROUPS)[number]

/** The route each group's reader must be allowed (method GET, as the table writes it). */
export const GROUP_SOURCE: Readonly<Record<CpPushGroup, string>> = {
  // A setup, an upgrade, a backup that failed: the shop's provisioning runs (owner, operator)
  operations: "/admin/cp/tenants/:id/provisioning",
  // A shop down: its usage and health probes (every role)
  health: "/admin/cp/tenants/:id/usage-health",
  // A payment overdue, a shop restricted for it: the payments page (every role)
  billing: "/admin/cp/payments",
  // A support request or a shop's answer waiting: the support desk (every role)
  support: "/admin/cp/support-requests",
}

export const isCpPushGroup = (value: unknown): value is CpPushGroup =>
  typeof value === "string" && (CP_PUSH_GROUPS as readonly string[]).includes(value)

/** Whether this role may read the group's page, as the route table decides. */
export function roleSees(role: CpStaffRole | null, group: CpPushGroup): boolean {
  if (role === null) {
    return false
  }
  const rule = CP_ROUTES.find((each) => each.method === "GET" && each.path === GROUP_SOURCE[group])
  return Array.isArray(rule?.access) && rule.access.includes(role)
}

/** The groups a role sees: what a device of theirs may get, and what a new one gets. */
export const visibleGroups = (role: CpStaffRole | null): CpPushGroup[] =>
  CP_PUSH_GROUPS.filter((group) => roleSees(role, group))
