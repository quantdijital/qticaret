import { validateAndTransformBody } from "@medusajs/framework/http"
import {
  PLAN_DOCUMENT_MAX_BYTES,
  RESEND_REPORT_MAX_BYTES,
  RESEND_REPORT_PATH,
  SHOP_APP_SIGN_IN_MAX_BYTES,
  SHOP_APP_SIGN_IN_PATH,
  shopAppSignInRequestSchema,
  signedPlanDocumentSchema,
  signedResendReportSchema,
} from "@qticaret/types/control-plane"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import { requireControlPlaneRequest } from "./control-plane-request"
import { rateLimit } from "./rate-limit"
import { guardStaffSignIn } from "./sign-in-lock"

/**
 * adr/0061 §3.2, Ek C9: the control plane's plan document push. No secret
 * and no session: the document is signed, and the route checks the
 * signature, the shop id and the serial. The body is held to 16 KB before
 * it is parsed (413 past it), then to the contract's strict schema (an
 * unknown field is a 400); pushes are rate limited per address.
 *
 * adr/0036 Ek 2026-12-11: a Resend report the control plane hands on, the
 * same way (signed, this shop's, fresh), held to 32 KB. Bounces come in
 * bursts after a campaign, so its limit is the webhooks' (600 a minute),
 * apart from the plan push's.
 *
 * adr/0094 Ek 2026-12-11b: the one-step sign-in's ask, a signed request
 * over the platform's network (the shop's public proxy does not pass
 * `/internal`). Its exact JSON bytes are kept for the signature; the
 * signature is checked before anything is read of it, then the strict
 * schema, then the same lockout as `POST /auth/user/emailpass`, last so a
 * request refused above is not counted against the address.
 */
export const CONTROL_PLANE_ROUTES = [
  {
    matcher: "/hooks/control-plane/plan",
    methods: ["POST" as const],
    bodyParser: { sizeLimit: PLAN_DOCUMENT_MAX_BYTES },
    middlewares: [
      rateLimit(() => RATE_LIMIT_PROFILES.control_plane_push),
      validateAndTransformBody(signedPlanDocumentSchema),
    ],
  },
  {
    matcher: RESEND_REPORT_PATH,
    methods: ["POST" as const],
    bodyParser: { sizeLimit: RESEND_REPORT_MAX_BYTES },
    middlewares: [
      rateLimit(() => RATE_LIMIT_PROFILES.webhook),
      validateAndTransformBody(signedResendReportSchema),
    ],
  },
  {
    matcher: SHOP_APP_SIGN_IN_PATH,
    methods: ["POST" as const],
    bodyParser: { sizeLimit: SHOP_APP_SIGN_IN_MAX_BYTES, preserveRawBody: true },
    middlewares: [
      rateLimit(() => RATE_LIMIT_PROFILES.control_plane_app_sign_in),
      requireControlPlaneRequest(),
      validateAndTransformBody(shopAppSignInRequestSchema),
      guardStaffSignIn,
    ],
  },
]
