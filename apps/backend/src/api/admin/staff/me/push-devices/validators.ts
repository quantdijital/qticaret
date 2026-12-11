import { z } from "@medusajs/framework/zod"
import { ALERT_GROUP_NAMES } from "../../../../../lib/notifications/feed"
import { isCleanText } from "../../../../../lib/security/text"
import { pushEndpointOf } from "../../../../../lib/staff-push/endpoint"

/** The device's name in the member's list: short, one line. */
export const PUSH_LABEL_MAX = 60

const groups = z
  .array(z.enum(ALERT_GROUP_NAMES as [string, ...string[]]))
  .max(ALERT_GROUP_NAMES.length)
  .refine((list) => new Set(list).size === list.length, "staff_push.groups_invalid")

// URL-safe base64 as browsers give it: the P-256 key (65 bytes), the 16-byte secret
const P256DH = /^[A-Za-z0-9_-]{86,88}={0,2}$/
const AUTH = /^[A-Za-z0-9_-]{21,24}={0,2}$/

// Its canonical WHATWG form goes on (security review B1): the one sealed and sent to
const pushEndpoint = z.string().transform((value, ctx) => {
  const endpoint = pushEndpointOf(value)
  if (endpoint === null) {
    ctx.addIssue({ code: "custom", message: "staff_push.endpoint_invalid" })
    return z.NEVER
  }
  return endpoint
})

/**
 * A browser's subscription, as `PushSubscription.toJSON()` gives it: only a
 * push service's https address (lib/staff-push/endpoint.ts), never another.
 * `old_endpoint`: the subscription it replaces (the service worker's
 * `pushsubscriptionchange`), saved in its place only for the member it was
 * saved for (security review, PR #734; workflows/staff-push/devices.ts).
 */
export const AdminPostMyPushDevice = z
  .object({
    subscription: z
      .object({
        endpoint: pushEndpoint,
        expirationTime: z.number().nullable().optional(),
        keys: z
          .object({
            p256dh: z.string().regex(P256DH, "staff_push.keys_invalid"),
            auth: z.string().regex(AUTH, "staff_push.keys_invalid"),
          })
          .strict(),
      })
      .strict(),
    old_endpoint: pushEndpoint.optional(),
    label: z
      .string()
      .trim()
      .min(1)
      .max(PUSH_LABEL_MAX)
      .refine((value) => isCleanText(value), "staff_push.label_invalid"),
    groups: groups.optional(),
  })
  .strict()

export type AdminPostMyPushDeviceType = z.infer<typeof AdminPostMyPushDevice>

/** The alert groups one device gets. */
export const AdminPatchMyPushDevice = z.object({ groups }).strict()

export type AdminPatchMyPushDeviceType = z.infer<typeof AdminPatchMyPushDevice>

/** A test push carries nothing. */
export const AdminPostMyPushDeviceTest = z.object({}).strict()
