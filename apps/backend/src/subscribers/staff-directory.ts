import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { staffDirectoryScheduler } from "../lib/control-plane/staff-directory-debounce"

/**
 * The staff changed (adr/0094 Ek 2026-12-11 §5): an invitation accepted
 * (`user.created`, acceptInviteWorkflow), a member removed (`user.deleted`,
 * removeUserAccountWorkflow) or an address or name changed
 * (`user.updated`, updateUsersWorkflow). The whole directory goes to the
 * control plane once the changes settle (five seconds after the last, one
 * send at a time; PR #737 review M2), so the app's entry gate lists the
 * shop without waiting for the hourly report; that report still catches
 * what no event tells (a role given or taken). Unmanaged, nothing is sent;
 * nothing is thrown.
 */
export default function staffDirectoryChanged({ container }: SubscriberArgs<{ id: string }>) {
  staffDirectoryScheduler.schedule(container)
  return Promise.resolve()
}

export const config: SubscriberConfig = {
  event: ["user.created", "user.updated", "user.deleted"],
}
