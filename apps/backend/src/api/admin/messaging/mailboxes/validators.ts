import { z } from "@medusajs/framework/zod"

/**
 * One mailbox change (docs/27 M7). Its full, strict shape is the
 * contract's (`mailboxActionSchema`, `@qticaret/types`), checked again
 * before it is signed and sent; here only its kind and a small body. Who
 * asked for more mailboxes is the signed-in staff member, never the body.
 */
export const AdminPostMailbox = z
  .object({
    action: z.enum(["enable", "check", "disable", "create", "reset_password", "delete", "order"]),
    local_part: z.string().max(64).optional(),
    name: z.string().max(80).optional(),
    password: z.string().max(128).nullable().optional(),
    mailbox_id: z.string().max(64).optional(),
    count: z.number().int().min(1).max(10).optional(),
  })
  .strict()

export type AdminPostMailboxType = z.infer<typeof AdminPostMailbox>
