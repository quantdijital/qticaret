import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import {
  AdminPostSupportMessage,
  AdminPostSupportRequest,
  AdminSupportNoBody,
  AdminSupportNoQuery,
} from "../admin/support-requests/validators"
import { requireUserActor } from "./actor"
import { rateLimit } from "./rate-limit"

/**
 * adr/0061 Ek "Destek talepleri": the owner's requests to the platform's
 * support (who may: `permission-rules.ts`, the owner's alone; a support
 * session never). People only, their writes within a budget per user,
 * each body strict.
 */
const S = "/admin/support-requests"

const uploadBudget = rateLimit(() => RATE_LIMIT_PROFILES.support_desk_upload, {
  identity: (req) => (req as AuthenticatedMedusaRequest).auth_context.actor_id,
})

const writeBudget = rateLimit(() => RATE_LIMIT_PROFILES.support_desk_write, {
  identity: (req) => (req as AuthenticatedMedusaRequest).auth_context.actor_id,
})

export const SUPPORT_DESK_ROUTES = [
  {
    matcher: S,
    methods: ["GET" as const],
    middlewares: [requireUserActor, validateAndTransformQuery(AdminSupportNoQuery, {})],
  },
  {
    matcher: S,
    methods: ["POST" as const],
    middlewares: [requireUserActor, writeBudget, validateAndTransformBody(AdminPostSupportRequest)],
  },
  // 2026-12-01: an image's bytes, read by the route itself (no body parser, 5 MB)
  {
    matcher: `${S}/attachments`,
    methods: ["POST" as const],
    bodyParser: false as const,
    middlewares: [
      requireUserActor,
      uploadBudget,
      validateAndTransformQuery(AdminSupportNoQuery, {}),
    ],
  },
  {
    matcher: `${S}/:id/attachments/:attachment_id`,
    methods: ["GET" as const],
    middlewares: [requireUserActor, validateAndTransformQuery(AdminSupportNoQuery, {})],
  },
  {
    matcher: `${S}/:id`,
    methods: ["GET" as const],
    middlewares: [requireUserActor, validateAndTransformQuery(AdminSupportNoQuery, {})],
  },
  {
    matcher: `${S}/:id/messages`,
    methods: ["POST" as const],
    middlewares: [requireUserActor, writeBudget, validateAndTransformBody(AdminPostSupportMessage)],
  },
  {
    matcher: `${S}/:id/read`,
    methods: ["POST" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminSupportNoBody)],
  },
  // Security review L2: closing and reopening spend the write budget too
  ...["close", "reopen"].map((action) => ({
    matcher: `${S}/:id/${action}`,
    methods: ["POST" as const],
    middlewares: [requireUserActor, writeBudget, validateAndTransformBody(AdminSupportNoBody)],
  })),
]
