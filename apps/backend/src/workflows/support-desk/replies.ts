import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type { SupportSummary } from "@qticaret/types/control-plane"
import { errorSummary, logger } from "../../lib/logging"
import { listSupportRequests } from "../../lib/control-plane/support-desk"
import type { SupportDeskOptions } from "../../lib/control-plane/support-desk"
import { notificationText } from "../../lib/notifications/messages"
import { STAFF_ROLES_MODULE } from "../../modules/staff-roles"
import type StaffRolesModuleService from "../../modules/staff-roles/service"
import { sendMessageWorkflow } from "../messaging/send-message"

type Container = MedusaContainer

/**
 * The platform's answers told to the owners (adr/0061 Ek "Destek
 * talepleri"): a light pull of the shop's own list (the control plane
 * never calls in for this), and for each request with an answer not yet
 * read, one bell alert and one e-mail to each owner's login per new answer
 * (the request's last message time keys both, so a check that runs again
 * tells nobody twice). The mail goes when the shop's mail goes out; the
 * bell is enough otherwise. Nothing is thrown: a notice that cannot go is
 * logged by code, and the next check tries again.
 */
export async function noticeSupportReplies(
  container: Container,
  options: SupportDeskOptions = {}
): Promise<{ noticed: number }> {
  const result = await listSupportRequests(options)
  if (result.kind !== "ok") {
    if (result.kind !== "unmanaged") {
      logger.warn({ event: "support_desk.reply_check_failed", kind: result.kind })
    }
    return { noticed: 0 }
  }
  let noticed = 0
  for (const request of result.value.requests) {
    if (request.unread > 0 && request.state === "waiting_shop") {
      if (await notice(container, request)) {
        noticed += 1
      }
    }
  }
  return { noticed }
}

async function notice(container: Container, request: SupportSummary): Promise<boolean> {
  const key = `support.reply:${request.id}:${request.last_message_at}`
  const notifications = container.resolve(Modules.NOTIFICATION)
  try {
    // The key is a column of the notification's own (unique); the filter type leaves it out
    const [seen] = await notifications.listNotifications(
      { idempotency_key: key } as Parameters<typeof notifications.listNotifications>[0],
      { select: ["id"], take: 1 }
    )
    if (seen) {
      return false
    }
    const values = { number: String(request.number), subject: request.subject }
    await notifications.createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      trigger_type: "support.reply",
      resource_id: request.id,
      idempotency_key: key,
      data: {
        kind: "support_reply",
        request_id: request.id,
        number: request.number,
        subject: request.subject,
        ...notificationText("support.reply", values),
      },
    })
  } catch (error) {
    logger.warn({ event: "support_desk.bell_failed", err: errorSummary(error) })
    return false
  }
  try {
    const owners = await container
      .resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
      .listStaffRoles({ role: "owner" }, { select: ["user_id"], take: 50 })
    // Security review L3: one owner's failed mail never keeps it from the others
    for (const owner of owners) {
      try {
        await sendMessageWorkflow(container).run({
          input: {
            template: "staff.support_reply",
            resource_id: owner.user_id,
            key: `${request.id}:${request.last_message_at}`,
            extra: { number: String(request.number), subject: request.subject },
          },
        })
      } catch (error) {
        logger.warn({ event: "support_desk.mail_failed", err: errorSummary(error) })
      }
    }
  } catch (error) {
    logger.warn({ event: "support_desk.mail_failed", err: errorSummary(error) })
  }
  return true
}
