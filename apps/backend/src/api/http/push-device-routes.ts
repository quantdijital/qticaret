import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import type { AuthenticatedMedusaRequest, MedusaRequest } from "@medusajs/framework/http"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import { AdminGetDashboardNoQuery } from "../admin/dashboard/validators"
import {
  AdminPatchMyPushDevice,
  AdminPostMyPushDevice,
  AdminPostMyPushDeviceTest,
} from "../admin/staff/me/push-devices/validators"
import { requireUserActor } from "./actor"
import { rateLimit } from "./rate-limit"

const callerOf = (req: MedusaRequest) =>
  (req as Partial<AuthenticatedMedusaRequest>).auth_context?.actor_id

// Each test is a call to a push service and a buzz on a phone: a few per member
const testLimit = rateLimit(() => RATE_LIMIT_PROFILES.push_test, { identity: callerOf })

const MATCHER = "/admin/staff/me/push-devices"

/**
 * A member's own push devices (adr/0094 §4; lib/staff `OWN`: the handlers
 * act on the caller's devices alone, another's reads as not found).
 */
export const PUSH_DEVICE_ROUTES = [
  {
    matcher: MATCHER,
    methods: ["GET" as const],
    middlewares: [requireUserActor, validateAndTransformQuery(AdminGetDashboardNoQuery, {})],
  },
  {
    matcher: MATCHER,
    methods: ["POST" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminPostMyPushDevice)],
  },
  {
    matcher: `${MATCHER}/:id`,
    methods: ["PATCH" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminPatchMyPushDevice)],
  },
  {
    matcher: `${MATCHER}/:id`,
    methods: ["DELETE" as const],
    middlewares: [requireUserActor],
  },
  {
    matcher: `${MATCHER}/:id/test`,
    methods: ["POST" as const],
    middlewares: [requireUserActor, testLimit, validateAndTransformBody(AdminPostMyPushDeviceTest)],
  },
]
