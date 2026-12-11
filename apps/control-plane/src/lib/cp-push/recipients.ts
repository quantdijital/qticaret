import type { CpStaffRole } from "../staff/roles"
import { roleSees } from "./groups"
import type { CpPushGroup } from "./groups"

/**
 * Who a staff alert reaches by push (adr/0094 Ek 2026-12-11): every
 * granted, active member whose role reads the group's page
 * (lib/cp-push/groups.ts), on each of their devices with that group on.
 */

/** A member as the staff module knows them (`membersOf`). */
export interface MemberStanding {
  role: CpStaffRole
  active: boolean
  /** Waiting for their first factor (a new member, or after a 2FA reset). */
  pending: boolean
}

export interface DeviceTarget {
  id: string
  user_id: string
  groups: readonly string[]
}

/**
 * The devices an alert of `group` goes to. A member deactivated, waiting
 * for their 2FA, or no longer staff gets nothing: their panel opens
 * nothing, so their phone gets nothing either.
 */
export function devicesFor<T extends DeviceTarget>(
  group: CpPushGroup,
  devices: readonly T[],
  members: ReadonlyMap<string, MemberStanding>
): T[] {
  return devices.filter((device) => {
    const member = members.get(device.user_id)
    return (
      member !== undefined &&
      member.active &&
      !member.pending &&
      roleSees(member.role, group) &&
      device.groups.includes(group)
    )
  })
}
