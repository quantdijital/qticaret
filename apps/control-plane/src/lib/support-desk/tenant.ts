import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import type {
  SupportCreateRequest,
  SupportListResponse,
  SupportOneResponse,
  SupportPostMessage,
  SupportStatus,
  SupportThreadResponse,
} from "@qticaret/types/control-plane"
import { supportDeskIn } from "../../workflows/modules"
import {
  markSupportReadWorkflow,
  openSupportRequestWorkflow,
  postSupportMessageWorkflow,
  setSupportStatusWorkflow,
} from "../../workflows/support-desk/support-desk"
import { auditShopAction, shopMessage, shopSummary } from "./views"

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
  const messages = await supportDeskIn(container).messagesOf(requestId, { internal: false })
  return { request, messages: messages.map(shopMessage) }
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
      now: new Date(),
    },
  })
  await auditShopAction(container, {
    tenantId,
    action: "support.request_opened",
    requestId: result.id,
    userId: input.author.id,
    extra: { category: input.category },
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
      now: new Date(),
    },
  })
  await auditShopAction(container, {
    tenantId,
    action: "support.shop_message",
    requestId: input.request_id,
    userId: input.author.id,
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
