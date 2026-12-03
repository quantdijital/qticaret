import { z } from "@medusajs/framework/zod"

/** A click on a card sends nothing: what runs is the stored payload (adr/0093 Ek 2026-12-04). */
export const AdminPostChatAction = z.object({}).strict()
export type AdminPostChatActionType = z.infer<typeof AdminPostChatAction>

/** `?offset=&limit=`: a page of the card's rows. */
export const AdminGetChatActionRows = z
  .object({
    offset: z.coerce.number().int().min(0).max(10_000).default(0),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict()
export type AdminGetChatActionRowsType = z.infer<typeof AdminGetChatActionRows>
