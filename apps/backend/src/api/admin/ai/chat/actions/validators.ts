import { z } from "@medusajs/framework/zod"

/** A click on a card sends nothing: what runs is the stored payload (adr/0093 Ek 2026-12-04). */
export const AdminPostChatAction = z.object({}).strict()
export type AdminPostChatActionType = z.infer<typeof AdminPostChatAction>

/** `?offset=&limit=&part=`: a page of the card's rows, or of what its run wrote. */
export const AdminGetChatActionRows = z
  .object({
    offset: z.coerce.number().int().min(0).max(10_000).default(0),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    // "result": the texts a run wrote (PR #701 security review O2)
    part: z.enum(["table", "result"]).default("table"),
  })
  .strict()
export type AdminGetChatActionRowsType = z.infer<typeof AdminGetChatActionRows>
