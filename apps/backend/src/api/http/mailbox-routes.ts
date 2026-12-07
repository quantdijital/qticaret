import { validateAndTransformBody } from "@medusajs/framework/http"
import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import { AdminPostMailbox } from "../admin/messaging/mailboxes/validators"
import { requireUserActor } from "./actor"
import { rateLimit } from "./rate-limit"
import { requireStrictReauth } from "./reauth"

/**
 * docs/27 M7: what opens, closes, empties or adds a mailbox on the shop's
 * domain, or sets its password, asks the owner to prove it again; reading
 * the MX again ("Doğrula") does not.
 */
export const MAILBOX_REAUTH_ACTIONS: ReadonlySet<string> = new Set([
  "enable",
  "disable",
  "create",
  "reset_password",
  "delete",
  "order",
])

export const mailboxNeedsReauth = (body: unknown): boolean => {
  const action = (body as { action?: unknown } | null | undefined)?.action
  return typeof action === "string" && MAILBOX_REAUTH_ACTIONS.has(action)
}

/** docs/27 M7: the shop's mailboxes, kept by the control plane at a mail provider. */
export const MAILBOX_ROUTES = [
  {
    matcher: "/admin/messaging/mailboxes",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  {
    matcher: "/admin/messaging/mailboxes",
    methods: ["POST" as const],
    middlewares: [
      requireUserActor,
      rateLimit(() => RATE_LIMIT_PROFILES.provider_check, {
        identity: (req) => (req as Partial<AuthenticatedMedusaRequest>).auth_context?.actor_id,
      }),
      validateAndTransformBody(AdminPostMailbox),
      requireStrictReauth((req) => mailboxNeedsReauth(req.validatedBody)),
    ],
  },
]
