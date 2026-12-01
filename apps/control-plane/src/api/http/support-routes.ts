import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import type { defineMiddlewares } from "@medusajs/framework/http"
import {
  GetSupportRequests,
  PostSupportAssign,
  PostSupportMessage,
} from "../admin/cp/support-requests/validators"
import { NoBody, NoQuery } from "../admin/cp/validators"

type MiddlewareConfig = Extract<Parameters<typeof defineMiddlewares>[0], { routes?: unknown }>
type MiddlewareRoute = NonNullable<MiddlewareConfig["routes"]>[number]

const S = "/admin/cp/support-requests"

/** What the support desk's staff routes take, strictly (adr/0061 Ek "Destek talepleri"). */
export const SUPPORT_ROUTE_MIDDLEWARES: MiddlewareRoute[] = [
  {
    matcher: S,
    methods: ["GET"],
    middlewares: [validateAndTransformQuery(GetSupportRequests, {})],
  },
  ...[`${S}/summary`, `${S}/assignees`, `${S}/:id`].map((matcher): MiddlewareRoute => ({
    matcher,
    methods: ["GET"],
    middlewares: [validateAndTransformQuery(NoQuery, {})],
  })),
  {
    matcher: `${S}/:id/attachments/:attachment_id`,
    methods: ["GET"],
    middlewares: [validateAndTransformQuery(NoQuery, {})],
  },
  // 2026-12-01: an image's bytes, read by the route itself (support-images.ts)
  {
    matcher: `${S}/:id/attachments`,
    methods: ["POST"],
    bodyParser: false,
  },
  {
    matcher: `${S}/:id/messages`,
    methods: ["POST"],
    middlewares: [validateAndTransformBody(PostSupportMessage)],
  },
  {
    matcher: `${S}/:id/assign`,
    methods: ["POST"],
    middlewares: [validateAndTransformBody(PostSupportAssign)],
  },
  ...["close", "reopen", "read"].map((action): MiddlewareRoute => ({
    matcher: `${S}/:id/${action}`,
    methods: ["POST"],
    middlewares: [validateAndTransformBody(NoBody)],
  })),
]
