import { z } from "@medusajs/framework/zod"
import { CLEAN } from "../../../../../lib/clean-text"
import { pushEndpointOf } from "../../../../../lib/cp-push/endpoint"
import { CP_PUSH_GROUPS } from "../../../../../lib/cp-push/groups"

/** The device's name in the member's list: short, one line. */
export const PUSH_LABEL_MAX = 60

const groups = z
  .array(z.enum(CP_PUSH_GROUPS))
  .max(CP_PUSH_GROUPS.length)
  .refine((list) => new Set(list).size === list.length, "cp.push_groups_invalid")

// URL-safe base64 as browsers give it: the P-256 key (65 bytes), the 16-byte secret
const P256DH = /^[A-Za-z0-9_-]{86,88}={0,2}$/
const AUTH = /^[A-Za-z0-9_-]{21,24}={0,2}$/

/** A push service's https address only (lib/cp-push/endpoint.ts), in its canonical form. */
const endpoint = z.string().transform((value, ctx) => {
  const canonical = pushEndpointOf(value)
  if (canonical === null) {
    ctx.addIssue({ code: "custom", message: "cp.push_endpoint_invalid" })
    return z.NEVER
  }
  return canonical
})

/**
 * A browser's subscription, as `PushSubscription.toJSON()` gives it
 * (the shop's api/admin/staff/me/push-devices/validators.ts).
 * `old_endpoint`: sent only by the service worker's renewal
 * (`pushsubscriptionchange`), the subscription it replaces (null when the
 * browser gave none); the route then takes it only for the caller's own
 * device (security review L3, shop panel PR).
 */
export const PostCpPushDevice = z
  .object({
    subscription: z
      .object({
        endpoint,
        expirationTime: z.number().nullable().optional(),
        keys: z
          .object({
            p256dh: z.string().regex(P256DH, "cp.push_keys_invalid"),
            auth: z.string().regex(AUTH, "cp.push_keys_invalid"),
          })
          .strict(),
      })
      .strict(),
    label: z.string().trim().min(1).max(PUSH_LABEL_MAX).regex(CLEAN, "cp.push_label_invalid"),
    groups: groups.optional(),
    old_endpoint: endpoint.nullable().optional(),
  })
  .strict()

export type PostCpPushDeviceType = z.infer<typeof PostCpPushDevice>

/** The push groups one device gets (the route table has no PATCH: a POST on the device). */
export const PostCpPushDeviceGroups = z.object({ groups }).strict()

export type PostCpPushDeviceGroupsType = z.infer<typeof PostCpPushDeviceGroups>

/** A test push carries nothing. */
export const PostCpPushDeviceTest = z.object({}).strict()
