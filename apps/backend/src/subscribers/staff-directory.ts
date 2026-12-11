import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { sendStaffDirectory } from "../lib/control-plane/staff-directory"
import { errorSummary, logger } from "../lib/logging"

/**
 * The staff changed (adr/0094 Ek 2026-12-11 §5): an invitation accepted
 * (`user.created`, acceptInviteWorkflow), a member removed (`user.deleted`,
 * removeUserAccountWorkflow) or an address or name changed
 * (`user.updated`, updateUsersWorkflow). The whole directory goes to the
 * control plane at once, so the app's entry gate lists the shop without
 * waiting for the hourly report; that report still catches what no event
 * tells (a role given or taken). Unmanaged, nothing is sent; nothing is
 * thrown.
 */
export default async function staffDirectoryChanged({ container }: SubscriberArgs<{ id: string }>) {
  try {
    await sendStaffDirectory(container)
  } catch (error) {
    logger.error({ event: "control_plane.staff_directory_failed", err: errorSummary(error) })
  }
}

export const config: SubscriberConfig = {
  event: ["user.created", "user.updated", "user.deleted"],
}
