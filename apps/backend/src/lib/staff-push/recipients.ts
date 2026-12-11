import { visibleTriggers } from "../notifications/access"
import { ALERT_GROUPS, ALERT_GROUP_NAMES } from "../notifications/feed"
import type { AlertGroup } from "../notifications/feed"
import type { StaffRole } from "../staff/permissions"

/**
 * Who a bell alert reaches by push (adr/0094 §3): its receiver alone when
 * it has one, else every member whose role sees its kind (`visibleTriggers`,
 * as the bell decides), on each of their devices that has its group on.
 */

/** The group a kind belongs to; a kind in no group (a booking's, a rate's) counts as `system`. */
export function groupOf(trigger: string | null | undefined): AlertGroup {
  const kind = trigger ?? ""
  return (
    ALERT_GROUP_NAMES.find((group) =>
      ALERT_GROUPS[group].some((prefix) => kind.startsWith(prefix))
    ) ?? "system"
  )
}

/** Whether this role's bell shows this kind (an untyped row: the owner's only). */
export function roleSees(role: StaffRole | null, trigger: string | null | undefined): boolean {
  const visible = visibleTriggers(role)
  return visible === null || (typeof trigger === "string" && visible.includes(trigger))
}

/** The groups a role sees anything of: what a new device of theirs gets. */
export function visibleGroups(role: StaffRole | null): AlertGroup[] {
  const visible = visibleTriggers(role)
  if (visible === null) {
    return [...ALERT_GROUP_NAMES]
  }
  return ALERT_GROUP_NAMES.filter((group) => visible.some((trigger) => groupOf(trigger) === group))
}

export interface AlertTarget {
  trigger_type: string | null
  receiver_id: string | null
}

export interface DeviceTarget {
  id: string
  user_id: string
  groups: readonly string[]
}

/**
 * The devices an alert goes to. A member without a role (taken off the
 * team) gets nothing; another's own alert never reaches anyone else.
 * `enrolled`: when the shop requires staff 2FA, the members who have set
 * it up; one who has not gets nothing (security review B2, PR #731: their
 * panel opens nothing until they do, so their phone gets nothing either).
 * Null: the shop does not require it.
 */
export function devicesFor<T extends DeviceTarget>(
  alert: AlertTarget,
  devices: readonly T[],
  roles: ReadonlyMap<string, StaffRole>,
  enrolled: ReadonlySet<string> | null
): T[] {
  const group = groupOf(alert.trigger_type)
  return devices.filter((device) => {
    if (alert.receiver_id && device.user_id !== alert.receiver_id) {
      return false
    }
    if (enrolled !== null && !enrolled.has(device.user_id)) {
      return false
    }
    const role = roles.get(device.user_id) ?? null
    return role !== null && roleSees(role, alert.trigger_type) && device.groups.includes(group)
  })
}
