import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { CP_STAFF_MODULE } from "../../modules/cp-staff"
import type CpStaffModuleService from "../../modules/cp-staff/service"
import type { StaffFilter } from "../../modules/support-desk/service-reads"
import { supportDeskIn } from "../../workflows/modules"
import {
  assignSupportRequestWorkflow,
  markSupportReadWorkflow,
  postSupportMessageWorkflow,
  setSupportStatusWorkflow,
} from "../../workflows/support-desk/support-desk"
import { uploadSupportAttachmentWorkflow } from "../../workflows/support-desk/attachments"
import type { AttachmentData } from "../../modules/support-desk/attachments"
import {
  STAFF_FALLBACK,
  attachmentView,
  attachmentsByMessage,
  firstOf,
  publicStaffName,
  staffMessage,
  staffNames,
  staffRow,
  staffRows,
} from "./views"
import type { CpSupportRow } from "./views"

type Container = MedusaContainer

/** What staff do on the support desk (adr/0061 Ek "Destek talepleri"); the route table decides who. */

async function requestOf(container: Container, requestId: string) {
  const row = await supportDeskIn(container).requestForStaff(requestId)
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "cp.support_unknown")
  }
  return row
}

export async function staffList(container: Container, filter: StaffFilter) {
  const { rows, count } = await supportDeskIn(container).listForStaff(filter)
  return {
    requests: await staffRows(container, rows),
    count,
    offset: filter.offset,
    limit: filter.limit,
  }
}

export async function staffThread(container: Container, requestId: string) {
  const row = await requestOf(container, requestId)
  const messages = await supportDeskIn(container).messagesOf(requestId, { internal: true })
  const images = await attachmentsByMessage(container, messages)
  return {
    request: await staffRow(container, row),
    messages: messages.map((message) => staffMessage(message, images.get(message.id))),
  }
}

/**
 * A staff reply or note. The shop sees the member's own name on a reply
 * (never their e-mail); a note keeps whatever names them to the team.
 */
export async function staffPost(
  container: Container,
  input: {
    requestId: string
    actor: string
    body: string
    internal: boolean
    attachmentIds?: readonly string[] | undefined
  }
): Promise<{ request: CpSupportRow }> {
  await requestOf(container, input.requestId)
  const known = (await staffNames(container, [input.actor])).get(input.actor)
  const name = input.internal
    ? firstOf(known?.name, STAFF_FALLBACK)
    : await publicStaffName(container, input.actor)
  const { result } = await postSupportMessageWorkflow(container).run({
    input: {
      requestId: input.requestId,
      tenantId: null,
      side: "staff",
      internal: input.internal,
      author: { id: input.actor, name },
      body: input.body,
      attachmentIds: input.attachmentIds,
      now: new Date(),
    },
  })
  return { request: await staffRow(container, result) }
}

export async function staffStatus(
  container: Container,
  requestId: string,
  action: "close" | "reopen"
): Promise<{ request: CpSupportRow }> {
  const { result } = await setSupportStatusWorkflow(container).run({
    input: { requestId, tenantId: null, action, now: new Date() },
  })
  return { request: await staffRow(container, result) }
}

export async function staffRead(
  container: Container,
  requestId: string
): Promise<{ request: CpSupportRow }> {
  const { result } = await markSupportReadWorkflow(container).run({
    input: { requestId, tenantId: null, side: "staff", now: new Date() },
  })
  return { request: await staffRow(container, result) }
}

/** The active, granted staff a request may be given to. */
export async function assignees(container: Container): Promise<{ id: string; name: string }[]> {
  const members = await container
    .resolve<CpStaffModuleService>(CP_STAFF_MODULE)
    .listCpStaffMembers(
      { deactivated_at: null, enrol_by: null },
      { select: ["user_id"], take: 200 }
    )
  const ids = members.map((member) => member.user_id)
  const names = await staffNames(container, ids)
  return ids
    .flatMap((id) => {
      const known = names.get(id)
      return known ? [{ id, name: firstOf(known.name, STAFF_FALLBACK) }] : []
    })
    .sort((a, b) => a.name.localeCompare(b.name, "tr"))
}

export async function staffAssign(
  container: Container,
  requestId: string,
  assigneeId: string | null
): Promise<{ request: CpSupportRow }> {
  if (assigneeId !== null && !(await assignees(container)).some((one) => one.id === assigneeId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "cp.support_assignee_unknown")
  }
  const { result } = await assignSupportRequestWorkflow(container).run({
    input: { requestId, assigneeId, now: new Date() },
  })
  return { request: await staffRow(container, result) }
}

/** One image a staff member uploads on a request, pending until their message names it. */
export async function staffUpload(
  container: Container,
  input: { requestId: string; actor: string; bytes: Buffer }
): Promise<{ attachment: ReturnType<typeof attachmentView> }> {
  const row = await requestOf(container, input.requestId)
  const { result } = await uploadSupportAttachmentWorkflow(container).run({
    input: {
      tenantId: row.tenant_id,
      requestId: row.id,
      side: "staff",
      uploaderId: input.actor,
      content: input.bytes.toString("base64"),
      now: new Date(),
    },
  })
  return { attachment: attachmentView(result) }
}

/** One sent image of the request (an internal note's too); 404 for any other. */
export async function staffAttachment(
  container: Container,
  requestId: string,
  id: string
): Promise<AttachmentData> {
  const row = await supportDeskIn(container).attachmentForStaff({ requestId, id })
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "cp.support_attachment_unknown")
  }
  return row
}
