import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import type {
  SupportCreateRequest,
  SupportListResponse,
  SupportOneResponse,
  SupportPostMessage,
  SupportStatus,
  SupportThreadResponse,
  SupportUploadResponse,
} from "@qticaret/types/control-plane"
import { notifyStaffLater } from "../cp-push/notify"
import { supportDeskIn } from "../../workflows/modules"
import {
  markSupportReadWorkflow,
  openSupportRequestWorkflow,
  postSupportMessageWorkflow,
  setSupportStatusWorkflow,
} from "../../workflows/support-desk/support-desk"
import { uploadSupportAttachmentWorkflow } from "../../workflows/support-desk/attachments"
import type { AttachmentData } from "../../modules/support-desk/attachments"
import {
  attachmentView,
  attachmentsByMessage,
  auditShopAction,
  shopMessage,
  shopSummary,
} from "./views"

type Container = MedusaContainer

/**
 * What a shop does with its support requests over its signed API (adr/0061
 * Ek "Destek talepleri"): `tenantId` is always the signature's. Each answer
 * is the request as the shop now sees it (its unread staff answers
 * counted). A request of another shop is as unknown as none.
 */

async function oneFor(container: Container, tenantId: string, requestId: string) {
  const row = await supportDeskIn(container).requestForShop(tenantId, requestId)
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "support.request_unknown")
  }
  return { request: shopSummary(row) } satisfies SupportOneResponse
}

export async function listShopRequests(
  container: Container,
  tenantId: string
): Promise<SupportListResponse> {
  const rows = await supportDeskIn(container).listForShop(tenantId)
  const requests = rows.map(shopSummary)
  return {
    requests,
    unread_total: requests.reduce((sum, request) => sum + request.unread, 0),
  }
}

export async function shopThread(
  container: Container,
  tenantId: string,
  requestId: string
): Promise<SupportThreadResponse> {
  const { request } = await oneFor(container, tenantId, requestId)
  const messages = await supportDeskIn(container).messagesForShop(tenantId, requestId)
  const images = await attachmentsByMessage(container, messages)
  return {
    request,
    messages: messages.map((message) => shopMessage(message, images.get(message.id))),
  }
}

export async function openShopRequest(
  container: Container,
  tenantId: string,
  input: SupportCreateRequest
): Promise<SupportOneResponse> {
  const { result } = await openSupportRequestWorkflow(container).run({
    input: {
      tenantId,
      subject: input.subject,
      category: input.category,
      body: input.body,
      author: input.author,
      attachmentIds: input.attachment_ids,
      now: new Date(),
    },
  })
  await auditShopAction(container, {
    tenantId,
    action: "support.request_opened",
    requestId: result.id,
    userId: input.author.id,
    extra: { category: input.category, images: input.attachment_ids?.length ?? 0 },
  })
  // adr/0094 Ek 2026-12-11: a new request waits for the staff, on their phones too
  notifyStaffLater(container, {
    kind: "support.request_opened",
    tenant_id: tenantId,
    request_id: result.id,
  })
  return await oneFor(container, tenantId, result.id)
}

export async function postShopMessage(
  container: Container,
  tenantId: string,
  input: SupportPostMessage
): Promise<SupportOneResponse> {
  await postSupportMessageWorkflow(container).run({
    input: {
      requestId: input.request_id,
      tenantId,
      side: "shop",
      internal: false,
      author: input.author,
      body: input.body,
      attachmentIds: input.attachment_ids,
      now: new Date(),
    },
  })
  await auditShopAction(container, {
    tenantId,
    action: "support.shop_message",
    requestId: input.request_id,
    userId: input.author.id,
    extra: { images: input.attachment_ids?.length ?? 0 },
  })
  notifyStaffLater(container, {
    kind: "support.shop_reply",
    tenant_id: tenantId,
    request_id: input.request_id,
  })
  return await oneFor(container, tenantId, input.request_id)
}

export async function markShopRead(
  container: Container,
  tenantId: string,
  requestId: string
): Promise<SupportOneResponse> {
  await markSupportReadWorkflow(container).run({
    input: { requestId, tenantId, side: "shop", now: new Date() },
  })
  return await oneFor(container, tenantId, requestId)
}

export async function setShopStatus(
  container: Container,
  tenantId: string,
  input: SupportStatus
): Promise<SupportOneResponse> {
  const before = await oneFor(container, tenantId, input.request_id)
  await setSupportStatusWorkflow(container).run({
    input: { requestId: input.request_id, tenantId, action: input.action, now: new Date() },
  })
  // Security review L2: a status already so changes nothing and writes no row
  if ((before.request.state === "closed") === (input.action === "close")) {
    return before
  }
  await auditShopAction(container, {
    tenantId,
    action: input.action === "close" ? "support.shop_closed" : "support.shop_reopened",
    requestId: input.request_id,
    userId: input.author.id,
  })
  return await oneFor(container, tenantId, input.request_id)
}

/**
 * One image the shop uploads for its next message (its bytes as signed),
 * kept pending under the shop's own id until that message names it.
 */
export async function uploadShopAttachment(
  container: Container,
  tenantId: string,
  bytes: Buffer
): Promise<SupportUploadResponse> {
  const { result } = await uploadSupportAttachmentWorkflow(container).run({
    input: {
      tenantId,
      requestId: null,
      side: "shop",
      uploaderId: tenantId,
      content: bytes.toString("base64"),
      now: new Date(),
    },
  })
  return { attachment: attachmentView(result) }
}

/** One image of a public message on one of the shop's own requests; 404 for any other. */
export async function shopAttachment(
  container: Container,
  tenantId: string,
  requestId: string,
  id: string
): Promise<AttachmentData> {
  const row = await supportDeskIn(container).attachmentForShop({ tenantId, requestId, id })
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "support.attachment_unknown")
  }
  return row
}
