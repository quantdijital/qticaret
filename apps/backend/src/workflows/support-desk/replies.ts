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

/** How long a new answer's owner e-mail is tried again on each check. */
export const REPLY_MAIL_RETRY_MS = 24 * 60 * 60 * 1000

/**
 * The platform's answers told to the owners (adr/0061 Ek "Destek
 * talepleri"): a light pull of the shop's own list (the control plane
 * never calls in for this). For each request with an answer not yet read:
 * one bell alert per new answer (keyed by the request's last public
 * message time, checked before it is written), and an e-mail to each
 * owner's login, keyed on its own (review L4): the mail is asked again on
 * every check for a day after the answer, and the messaging layer sends
 * it once per owner and key, again only after a failed send. The mail
 * goes when the shop's mail goes out; the bell is enough otherwise.
 * Nothing is thrown: what cannot go is logged by code.
 */
export async function noticeSupportReplies(
  container: Container,
  options: SupportDeskOptions & { at?: number } = {}
): Promise<{ noticed: number }> {
  const result = await listSupportRequests(options)
  if (result.kind !== "ok") {
    if (result.kind !== "unmanaged") {
      logger.warn({ event: "support_desk.reply_check_failed", kind: result.kind })
    }
    return { noticed: 0 }
  }
  const at = options.at ?? Date.now()
  let noticed = 0
  for (const request of result.value.requests) {
    if (request.unread === 0 || request.state !== "waiting_shop") {
      continue
    }
    if (await ringBell(container, request)) {
      noticed += 1
    }
    if (at - new Date(request.last_message_at).getTime() < REPLY_MAIL_RETRY_MS) {
      await mailOwners(container, request)
    }
  }
  return { noticed }
}

/** The bell, once per new answer; true when it rang now. */
async function ringBell(container: Container, request: SupportSummary): Promise<boolean> {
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
    return true
  } catch (error) {
    logger.warn({ event: "support_desk.bell_failed", err: errorSummary(error) })
    return false
  }
}

/** Each owner's e-mail, one by one: one failure never keeps it from the others. */
async function mailOwners(container: Container, request: SupportSummary): Promise<void> {
  let owners: { user_id: string }[]
  try {
    owners = await container
      .resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
      .listStaffRoles({ role: "owner" }, { select: ["user_id"], take: 50 })
  } catch (error) {
    logger.warn({ event: "support_desk.mail_failed", err: errorSummary(error) })
    return
  }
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
}
