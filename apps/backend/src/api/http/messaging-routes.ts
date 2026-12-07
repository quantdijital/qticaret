import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import type { RateLimitProfile } from "../../lib/security/rate-limit"
import { AdminPostAiCreditOrder } from "../admin/ai/validators"
import {
  AdminPostTemplateBody,
  AdminPostTemplateTexts,
  AdminPostTemplateTranslation,
  AdminRenderTemplateBody,
} from "../admin/messaging/customer-messages/validators"
import { AdminPostEmailForwarding } from "../admin/messaging/email-forwarding/validators"
import { AdminPostSenderDomain } from "../admin/messaging/sender-domain/validators"
import { AdminPostSmtpTest } from "../admin/messaging/smtp/test/validators"
import {
  AdminGetSuppressions,
  AdminPostSuppression,
} from "../admin/messaging/suppressions/validators"
import { requireUserActor } from "./actor"
import { rateLimit } from "./rate-limit"
import { requireStrictReauth } from "./reauth"

/**
 * docs/27 M6 (review O6): what sends the shop's mail somewhere new asks the
 * owner to prove it again: forwarding on/off or the catch-all, a new
 * target (its code mail) or its verification, a new route. Removing one
 * and asking for a code again do not.
 */
export const FORWARDING_REAUTH_ACTIONS: ReadonlySet<string> = new Set([
  "set",
  "add_target",
  "verify_target",
  "add_route",
])

export const forwardingNeedsReauth = (body: unknown): boolean => {
  const action = (body as { action?: unknown } | null | undefined)?.action
  return typeof action === "string" && FORWARDING_REAUTH_ACTIONS.has(action)
}

/**
 * The order e-mails' block editor preview (docs/27 M3), as the campaign's
 * (`campaign_render`): asked 700 ms after the last change, so a budget for
 * typing; each one compiles MJML.
 */
const BODY_RENDER: RateLimitProfile = {
  name: "message_body_render",
  perIdentityAnyIp: { max: 120, windowMs: 10 * 60 * 1000 },
}

const perStaff = () =>
  rateLimit(() => RATE_LIMIT_PROFILES.provider_check, {
    identity: (req) => (req as Partial<AuthenticatedMedusaRequest>).auth_context?.actor_id,
  })

/** F9 (adr/0036): Resend's signed delivery reports and the suppression list. */
export const MESSAGING_ROUTES = [
  // The signature covers the exact bytes Resend sent
  {
    matcher: "/hooks/resend",
    methods: ["POST" as const],
    bodyParser: { preserveRawBody: true },
    middlewares: [rateLimit(() => RATE_LIMIT_PROFILES.webhook)],
  },
  // docs/27 M2: the marketing e-mail credits, and a pack's request within the AI top-up's budget
  {
    matcher: "/admin/messaging/email-credits",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  {
    matcher: "/admin/messaging/email-credits/orders",
    methods: ["POST" as const],
    middlewares: [
      requireUserActor,
      rateLimit(() => RATE_LIMIT_PROFILES.ai_credit_order, {
        identity: (req) => (req as AuthenticatedMedusaRequest).auth_context.actor_id,
      }),
      validateAndTransformBody(AdminPostAiCreditOrder),
    ],
  },
  // docs/27 M6: free forwarding of the shop's addresses, kept by the control plane
  {
    matcher: "/admin/messaging/email-forwarding",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  {
    matcher: "/admin/messaging/email-forwarding",
    methods: ["POST" as const],
    middlewares: [
      requireUserActor,
      perStaff(),
      validateAndTransformBody(AdminPostEmailForwarding),
      requireStrictReauth((req) => forwardingNeedsReauth(req.validatedBody)),
    ],
  },
  // docs/27 M5: the automations' opens and clicks, numbers only
  {
    matcher: "/admin/messaging/email-metrics",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  // F10 M11: how the consents are reaching İYS
  { matcher: "/admin/messaging/iys", methods: ["GET" as const], middlewares: [requireUserActor] },
  {
    matcher: "/admin/messaging/suppressions",
    methods: ["GET" as const],
    middlewares: [requireUserActor, validateAndTransformQuery(AdminGetSuppressions, {})],
  },
  {
    matcher: "/admin/messaging/suppressions",
    methods: ["POST" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminPostSuppression)],
  },
  {
    matcher: "/admin/messaging/suppressions/:id",
    methods: ["DELETE" as const],
    middlewares: [requireUserActor],
  },
  {
    matcher: "/admin/messaging/templates*",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  // adr/0036 Ek 2026-11-10: the shop's words for its customer messages, and a draft's preview
  {
    matcher: "/admin/messaging/templates/:name/preview",
    methods: ["POST" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminPostTemplateTexts)],
  },
  {
    matcher: "/admin/messaging/customer-messages",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  {
    matcher: "/admin/messaging/customer-messages/:name",
    methods: ["POST" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminPostTemplateTexts)],
  },
  // docs/27 M3: its e-mail laid out in blocks, and the editor's live preview (asked as one types)
  {
    matcher: "/admin/messaging/customer-messages/:name/body",
    methods: ["POST" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminPostTemplateBody)],
  },
  {
    matcher: "/admin/messaging/customer-messages/:name/render",
    methods: ["POST" as const],
    middlewares: [
      requireUserActor,
      rateLimit(() => BODY_RENDER, {
        identity: (req) => (req as Partial<AuthenticatedMedusaRequest>).auth_context?.actor_id,
      }),
      validateAndTransformBody(AdminRenderTemplateBody),
    ],
  },
  // docs/24 E3: its words in another language
  {
    matcher: "/admin/messaging/customer-messages/:name/translations/:locale",
    methods: ["POST" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminPostTemplateTranslation)],
  },
  {
    matcher: "/admin/messaging/sender-domain",
    methods: ["GET" as const, "DELETE" as const],
    middlewares: [requireUserActor],
  },
  // Each asks Resend: a small budget per staff member
  {
    matcher: "/admin/messaging/sender-domain",
    methods: ["POST" as const],
    middlewares: [requireUserActor, perStaff(), validateAndTransformBody(AdminPostSenderDomain)],
  },
  {
    matcher: "/admin/messaging/sender-domain/check",
    methods: ["POST" as const],
    middlewares: [requireUserActor, perStaff()],
  },
  // adr/0036 Ek 2026-11-10: an e-mail through the shop's own mail server, to the caller
  {
    matcher: "/admin/messaging/smtp/test",
    methods: ["POST" as const],
    middlewares: [requireUserActor, perStaff(), validateAndTransformBody(AdminPostSmtpTest)],
  },
]
