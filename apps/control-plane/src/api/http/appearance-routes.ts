import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import type { defineMiddlewares } from "@medusajs/framework/http"
import { CP_APPEARANCE_PATHS } from "@qticaret/types/control-plane"
import { PostCpAppearance, PostCpPreferences } from "../admin/cp/appearance/validators"
import { NoQuery } from "../admin/cp/validators"

type MiddlewareConfig = Extract<Parameters<typeof defineMiddlewares>[0], { routes?: unknown }>
type MiddlewareRoute = NonNullable<MiddlewareConfig["routes"]>[number]

const noQuery = validateAndTransformQuery(NoQuery, {})

/** What the panel's look's routes take, strictly (adr/0061 Ek 2026-12-10). */
export const APPEARANCE_ROUTE_MIDDLEWARES: MiddlewareRoute[] = [
  ...[
    CP_APPEARANCE_PATHS.settings,
    CP_APPEARANCE_PATHS.public,
    `${CP_APPEARANCE_PATHS.images}/:id`,
  ].map((matcher) => ({ matcher, methods: ["GET" as const], middlewares: [noQuery] })),
  {
    matcher: CP_APPEARANCE_PATHS.settings,
    methods: ["POST"],
    middlewares: [validateAndTransformBody(PostCpAppearance)],
  },
  // An image's bytes, read by the route itself (http/support-images.ts `readStaffUpload`)
  {
    matcher: `${CP_APPEARANCE_PATHS.uploads}/:kind`,
    methods: ["POST"],
    bodyParser: false,
    middlewares: [noQuery],
  },
  {
    matcher: "/admin/cp/me/preferences",
    methods: ["POST"],
    middlewares: [validateAndTransformBody(PostCpPreferences)],
  },
]
