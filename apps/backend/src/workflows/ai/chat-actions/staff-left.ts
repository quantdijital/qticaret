import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type { ActionRow } from "../../../lib/ai/chat/actions/block"
import { errorSummary, logger } from "../../../lib/logging"
import { AUDIT_LOG_MODULE } from "../../../modules/audit-log"
import type AuditLogModuleService from "../../../modules/audit-log/service"
import { notifyTeam } from "./notify"

/**
 * A staff member left with plans of theirs (adr/0093 Ek 2026-12-05, PR
 * #697 review C1, D6): the plans not yet run were cancelled by the store
 * (`forgetStaff`); each is told to the team's owners and admins and kept
 * in the audit log. Their own alerts go with them. A return still to make
 * stays and is run by the job, its outcome told to the team.
 */

export const STAFF_LEFT_ROUTE = "workflow staff-remove-member"

/** Medusa's notification records beyond its published interface (as `retention-contacts.ts`). */
interface NotificationRows {
  listNotifications: (
    filters: { receiver_id: string; channel: string },
    config: { select: string[]; take: number }
  ) => Promise<{ id: string }[]>
  deleteNotifications: (ids: string[]) => Promise<void>
}

export async function afterStaffLeft(
  container: Pick<MedusaContainer, "resolve">,
  userId: string,
  cancelled: readonly ActionRow[]
): Promise<void> {
  for (const row of cancelled) {
    await notifyTeam(container, row, "cancelled", { error_code: "ai.action_approver_removed" })
    try {
      await container.resolve<AuditLogModuleService>(AUDIT_LOG_MODULE).record({
        kind: "mutation",
        action: STAFF_LEFT_ROUTE,
        actor_type: "system",
        actor_id: null,
        resource_type: "ai_chat_action",
        resource_id: row.id,
        changes: {
          via: "assistant",
          action_id: row.id,
          kind: row.kind,
          op: "cancel",
          status: "cancelled",
          reason: "ai.action_approver_removed",
          approver: userId,
        },
      })
    } catch (error) {
      logger.error({ event: "audit.write_failed", actionId: row.id, err: errorSummary(error) })
    }
  }
  try {
    const rows = container.resolve(Modules.NOTIFICATION) as unknown as NotificationRows
    // In pages until none is left (review Y3); bounded, so a delete that does nothing ends
    for (let page = 0; page < 50; page += 1) {
      const own = await rows.listNotifications(
        { receiver_id: userId, channel: "feed" },
        { select: ["id"], take: 1000 }
      )
      if (own.length === 0) {
        break
      }
      await rows.deleteNotifications(own.map((row) => row.id))
    }
  } catch (error) {
    logger.error({ event: "ai.staff_alerts_forget_failed", err: errorSummary(error) })
  }
}
