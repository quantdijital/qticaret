import { z } from "@medusajs/framework/zod"
import {
  SUPPORT_CATEGORIES,
  supportAttachmentIdsSchema,
  supportText,
} from "@qticaret/types/control-plane"

const id = z.string().regex(/^[A-Za-z0-9_]{1,64}$/)

/** Staff's list (adr/0061 Ek "Destek talepleri"): which requests, which page. */
export const GetSupportRequests = z
  .object({
    state: z.enum(["open", "waiting_staff", "closed", "all"]).default("open"),
    tenant_id: id.optional(),
    category: z.enum(SUPPORT_CATEGORIES).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
export type GetSupportRequestsType = z.infer<typeof GetSupportRequests>

/**
 * A staff reply (the shop reads it) or an internal note (it never does);
 * plain text, and the member's own pending images (at most five).
 */
export const PostSupportMessage = z
  .object({
    body: supportText,
    internal: z.boolean().default(false),
    attachment_ids: supportAttachmentIdsSchema.optional(),
  })
  .strict()
export type PostSupportMessageType = z.infer<typeof PostSupportMessage>

/** Who looks after it: an active staff member's user id, or null for nobody. */
export const PostSupportAssign = z.object({ assignee_id: id.nullable() }).strict()
export type PostSupportAssignType = z.infer<typeof PostSupportAssign>
