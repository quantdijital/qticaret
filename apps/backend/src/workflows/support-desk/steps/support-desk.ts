import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import type { SupportCategory, SupportSummary } from "@qticaret/types/control-plane"
import {
  markSupportRead,
  openSupportRequest,
  postSupportMessage,
  setSupportStatus,
} from "../../../lib/control-plane/support-desk"
import { authorOf, unwrap } from "../../../lib/support-desk/shop"

/**
 * The shop's writes on its support requests (adr/0061 Ek "Destek
 * talepleri"), each one signed call to the control plane, the workflow's
 * only step. Their compensation has nothing to do: nothing after the call
 * can fail, and the control plane offers a shop no way to take a message
 * back (a request opened by mistake is closed, by the shop or by staff).
 */

export interface OpenSupportInput {
  user_id: string
  subject: string
  category: SupportCategory
  body: string
  attachment_ids?: string[] | undefined
}

export const openSupportStep = createStep(
  "support-desk-open",
  async (input: OpenSupportInput, { container }) => {
    const author = await authorOf(container, input.user_id)
    const { request } = unwrap(
      await openSupportRequest({
        subject: input.subject,
        category: input.category,
        body: input.body,
        author,
        ...(input.attachment_ids?.length ? { attachment_ids: input.attachment_ids } : {}),
      })
    )
    return new StepResponse<SupportSummary>(request)
  },
  () => Promise.resolve()
)

export interface PostSupportInput {
  user_id: string
  request_id: string
  body: string
  attachment_ids?: string[] | undefined
}

export const postSupportStep = createStep(
  "support-desk-message",
  async (input: PostSupportInput, { container }) => {
    const author = await authorOf(container, input.user_id)
    const { request } = unwrap(
      await postSupportMessage({
        request_id: input.request_id,
        body: input.body,
        author,
        ...(input.attachment_ids?.length ? { attachment_ids: input.attachment_ids } : {}),
      })
    )
    return new StepResponse<SupportSummary>(request)
  },
  () => Promise.resolve()
)

export interface SupportStatusInput {
  user_id: string
  request_id: string
  action: "close" | "reopen"
}

export const supportStatusStep = createStep(
  "support-desk-status",
  async (input: SupportStatusInput, { container }) => {
    const author = await authorOf(container, input.user_id)
    const { request } = unwrap(
      await setSupportStatus({ request_id: input.request_id, action: input.action, author })
    )
    return new StepResponse<SupportSummary>(request)
  },
  () => Promise.resolve()
)

export const supportReadStep = createStep(
  "support-desk-read",
  async (input: { request_id: string }) => {
    const { request } = unwrap(await markSupportRead(input.request_id))
    return new StepResponse<SupportSummary>(request)
  },
  // A read mark is nothing to take back
  () => Promise.resolve()
)
