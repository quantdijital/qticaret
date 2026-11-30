import { z } from "@medusajs/framework/zod"

/**
 * One forwarding change (docs/27 M6). Its full, strict shape is the
 * contract's (`emailForwardingActionSchema`, `@qticaret/types`), checked
 * again before it is signed and sent; here only its kind and a small body.
 */
export const AdminPostEmailForwarding = z
  .object({
    action: z.enum([
      "set",
      "add_target",
      "verify_target",
      "resend_code",
      "remove_target",
      "add_route",
      "remove_route",
    ]),
    enabled: z.boolean().optional(),
    catch_all_target_id: z.string().max(64).nullable().optional(),
    address: z.string().max(254).optional(),
    target_id: z.string().max(64).optional(),
    code: z.string().max(6).optional(),
    local_part: z.string().max(64).optional(),
    route_id: z.string().max(64).optional(),
  })
  .strict()

export type AdminPostEmailForwardingType = z.infer<typeof AdminPostEmailForwarding>
