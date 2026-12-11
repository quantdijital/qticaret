import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import type { defineMiddlewares } from "@medusajs/framework/http"
import { CP_RATE_LIMIT_PROFILES } from "../../lib/rate-limit-profiles"
import {
  PostCpPushDevice,
  PostCpPushDeviceGroups,
  PostCpPushDeviceTest,
} from "../admin/cp/me/push-devices/validators"
import { NoQuery } from "../admin/cp/validators"
import { userIdOf } from "./caller"
import { rateLimit } from "./rate-limit"

type MiddlewareConfig = Extract<Parameters<typeof defineMiddlewares>[0], { routes?: unknown }>
type MiddlewareRoute = NonNullable<MiddlewareConfig["routes"]>[number]

const BASE = "/admin/cp/me/push-devices"
const noQuery = validateAndTransformQuery(NoQuery, {})

/** What one's own push devices' routes take, strictly (adr/0094 Ek 2026-12-11). */
export const PUSH_ROUTE_MIDDLEWARES: MiddlewareRoute[] = [
  { matcher: BASE, methods: ["GET"], middlewares: [noQuery] },
  { matcher: BASE, methods: ["POST"], middlewares: [validateAndTransformBody(PostCpPushDevice)] },
  {
    matcher: `${BASE}/:id`,
    methods: ["POST"],
    middlewares: [validateAndTransformBody(PostCpPushDeviceGroups)],
  },
  { matcher: `${BASE}/:id`, methods: ["DELETE"], middlewares: [noQuery] },
  {
    matcher: `${BASE}/:id/test`,
    methods: ["POST"],
    // Per member, every address together: each one calls a push service and buzzes a phone
    middlewares: [
      rateLimit(() => CP_RATE_LIMIT_PROFILES.push_test, { identity: userIdOf }),
      validateAndTransformBody(PostCpPushDeviceTest),
    ],
  },
]
