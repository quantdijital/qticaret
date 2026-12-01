import { z } from "@medusajs/framework/zod"
import {
  SUPPORT_CATEGORIES,
  SUPPORT_SUBJECT_MAX,
  supportAttachmentIdsSchema,
  supportLine,
  supportText,
} from "@qticaret/types/control-plane"

/** "Yeni talep": subject, category, message; plain text (adr/0061 Ek "Destek talepleri"). */
export const AdminPostSupportRequest = z
  .object({
    subject: supportLine(SUPPORT_SUBJECT_MAX),
    category: z.enum(SUPPORT_CATEGORIES),
    body: supportText,
    /** The shop's own images uploaded for it (at most five). */
    attachment_ids: supportAttachmentIdsSchema.optional(),
  })
  .strict()
export type AdminPostSupportRequestType = z.infer<typeof AdminPostSupportRequest>

/** The shop's answer on a request. */
export const AdminPostSupportMessage = z
  .object({ body: supportText, attachment_ids: supportAttachmentIdsSchema.optional() })
  .strict()
export type AdminPostSupportMessageType = z.infer<typeof AdminPostSupportMessage>

export const AdminSupportNoBody = z.object({}).strict()
export const AdminSupportNoQuery = z.object({}).strict()
