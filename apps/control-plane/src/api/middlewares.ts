import { defineMiddlewares } from "@medusajs/framework/http"
import {
  AI_CREDITS_PATHS,
  AI_CREDIT_ORDER_MAX_BYTES,
  EMAIL_CREDITS_PATHS,
  EMAIL_FORWARDING_MAX_BYTES,
  EMAIL_FORWARDING_PATHS,
  EMAIL_RELAY_MAX_BYTES,
  EMAIL_RELAY_PATHS,
  SUPPORT_DESK_MAX_BYTES,
  SUPPORT_DESK_PATHS,
  MAILBOX_MAX_BYTES,
  MAILBOX_PATHS,
  USAGE_REPORT_MAX_BYTES,
  APP_ENTRY_MAX_BYTES,
  APP_ENTRY_PATHS,
  STAFF_DIRECTORY_MAX_BYTES,
  STAFF_DIRECTORY_PATH,
} from "@qticaret/types/control-plane"
import { APP_ENTRY_ROUTE_MIDDLEWARES } from "./http/app-entry"
import {
  RESEND_EVENTS_PATH,
  SES_EVENTS_PATH,
  SES_INBOUND_PATH,
  SHOP_ENTRY_PATH,
} from "../lib/route-allowlist"
import { routePath } from "./http/request"
import { CP_RATE_LIMIT_PROFILES } from "../lib/rate-limit-profiles"
import { AI_ROUTE_MIDDLEWARES } from "./http/ai-routes"
import { APPEARANCE_ROUTE_MIDDLEWARES } from "./http/appearance-routes"
import { PUSH_ROUTE_MIDDLEWARES } from "./http/push-routes"
import { MAILBOX_ROUTE_MIDDLEWARES } from "./http/mailbox-routes"
import { auditAuth, auditCpRequests } from "./http/audit"
import { CP_ROUTE_MIDDLEWARES } from "./http/cp-routes"
import { csrfProtection } from "./http/csrf"
import { cpErrorHandler } from "./http/error-handler"
import { FLEET_ROUTE_MIDDLEWARES } from "./http/fleet-routes"
import { rejectAmbiguousPath, requestBasics, routeAllowlist } from "./http/guards"
import { authIdentity, authProfile, rateLimit } from "./http/rate-limit"
import { gateRegistration } from "./http/register-gate"
import { noteSessionEnd, noteSessionStart } from "./http/sessions"
import { readRawBody } from "./http/raw-body"
import { rotateSession } from "./http/session-rotation"
import { guardSecondStep, noteSignInChallenge } from "./http/sign-in-code"
import { guardCpSignIn } from "./http/sign-in-lock"
import { guardCpStaff } from "./http/staff-guard"
import { guardTenantApi, tenantCallerOf } from "./http/tenant-api"
import { releaseVerifiedAddressSlot, tenantApiAddressLimit } from "./http/tenant-api-address"
import { SUPPORT_ROUTE_MIDDLEWARES } from "./http/support-routes"
import { TENANT_ROUTE_MIDDLEWARES } from "./http/tenant-routes"
import { VAULT_ROUTE_MIDDLEWARES } from "./http/vault-routes"

export default defineMiddlewares({
  // Ek C19 M1: errors logged by code only, database texts never answered
  errorHandler: cpErrorHandler,
  routes: [
    // Global (no `methods`): these run before every core route middleware
    // and handler, so the allowlist answers 404 for Medusa's commerce routes
    // (adr/0061 §1.1). They run after Medusa's own global ones (body parser,
    // CORS). C4 (L5): a cookie mutation from another origin is refused
    {
      matcher: "/*",
      middlewares: [requestBasics, rejectAmbiguousPath, routeAllowlist, csrfProtection],
    },
    {
      matcher: "/auth/*",
      methods: ["POST"],
      middlewares: [rateLimit(authProfile, { identity: authIdentity })],
    },
    // C4: staff sign-in, recorded (L6); adr/0091 Ek 2026-12-02 §4.3: the lockout per
    // address before the password is read; a 2FA challenge noted to its login (M4)
    {
      matcher: "/auth/user/emailpass",
      methods: ["POST"],
      middlewares: [auditAuth("cp.auth.sign_in"), guardCpSignIn, noteSignInChallenge],
    },
    // C4 (L1): a login only for an invitation's own address
    {
      matcher: "/auth/user/emailpass/register",
      methods: ["POST"],
      middlewares: [auditAuth("cp.auth.register"), gateRegistration],
    },
    // C4: a staff member's sessions are noted as they open and close; the
    // index is what makes one count. adr/0091 Ek 2026-12-02: a sign-in opens
    // its session on a fresh id
    {
      matcher: "/auth/session",
      methods: ["POST"],
      middlewares: [auditAuth("cp.auth.session_open"), rotateSession, noteSessionStart],
    },
    {
      matcher: "/auth/session",
      methods: ["DELETE"],
      middlewares: [auditAuth("cp.auth.sign_out"), noteSessionEnd],
    },
    // C4: a sign-in's 2FA step, counted against the challenge's own login
    {
      matcher: "/auth/mfa/challenges/:id/verify",
      methods: ["POST"],
      middlewares: [auditAuth("cp.auth.second_step"), guardSecondStep],
    },
    {
      matcher: "/admin/*",
      middlewares: [rateLimit(() => CP_RATE_LIMIT_PROFILES.admin_default)],
    },
    // C4 (adr/0061 §3.5): every request recorded once answered (refusals
    // too), then the staff guard: the route table's row, the credential,
    // 2FA, the step-up. Global, so they run before each route's own
    // validation and handler
    {
      matcher: "/admin/cp/*",
      middlewares: [auditCpRequests, guardCpStaff],
    },
    // Ek C9: the shops' signed API, its own group: the route table's row and
    // the shop's signature, never a staff credential (lib/fleet/tenant-api-routes.ts)
    {
      matcher: "/tenant-api/*",
      middlewares: [
        // PR #371 D4: per address only what no signature vouched for
        tenantApiAddressLimit(),
        // adr/0085 §2: a provider body read as its bytes (JSON or a form), before the signature
        readRawBody,
        guardTenantApi,
        // PR #374 review Y1: a verified shop's request no longer holds its address's slot
        releaseVerifiedAddressSlot,
        // C13 review M1: then per verified shop, whatever its address
        rateLimit(
          (req) =>
            routePath(req).startsWith("/tenant-api/v1/ai/")
              ? CP_RATE_LIMIT_PROFILES.tenant_api_ai
              : routePath(req).startsWith("/tenant-api/v1/email/")
                ? CP_RATE_LIMIT_PROFILES.tenant_api_email
                : routePath(req).startsWith("/tenant-api/v1/support/")
                  ? CP_RATE_LIMIT_PROFILES.tenant_api_support
                  : CP_RATE_LIMIT_PROFILES.tenant_api_signer,
          {
            identity: (req) => tenantCallerOf(req)?.tenantId,
          }
        ),
      ],
    },
    // Ek C13: the usage report's signature covers its exact bytes; held to 4 KB (413 past it)
    {
      matcher: "/tenant-api/v1/usage",
      methods: ["POST"],
      bodyParser: { sizeLimit: USAGE_REPORT_MAX_BYTES, preserveRawBody: true },
    },
    // adr/0085 K11: a top-up request's signature covers its exact bytes; held to 1 KB
    {
      matcher: AI_CREDITS_PATHS.orders,
      methods: ["POST"],
      bodyParser: { sizeLimit: AI_CREDIT_ORDER_MAX_BYTES, preserveRawBody: true },
    },
    // adr/0085 §2: the gateway call: no body parser, its bytes read raw (`readRawBody`)
    {
      matcher: AI_CREDITS_PATHS.calls,
      methods: ["POST"],
      bodyParser: false,
    },
    // docs/27 M1: one rendered e-mail; its signature covers its exact bytes
    {
      matcher: EMAIL_RELAY_PATHS.send,
      methods: ["POST"],
      bodyParser: { sizeLimit: EMAIL_RELAY_MAX_BYTES, preserveRawBody: true },
    },
    // docs/27 M2: an e-mail pack's top-up request, held to 1 KB like the AI one
    {
      matcher: EMAIL_CREDITS_PATHS.orders,
      methods: ["POST"],
      bodyParser: { sizeLimit: AI_CREDIT_ORDER_MAX_BYTES, preserveRawBody: true },
    },
    // adr/0061 Ek "Destek talepleri": a support desk write's signature covers its exact bytes
    ...[
      SUPPORT_DESK_PATHS.requests,
      SUPPORT_DESK_PATHS.messages,
      SUPPORT_DESK_PATHS.read,
      SUPPORT_DESK_PATHS.status,
    ].map((matcher) => ({
      matcher,
      methods: ["POST" as const],
      bodyParser: { sizeLimit: SUPPORT_DESK_MAX_BYTES, preserveRawBody: true },
    })),
    // 2026-12-01: a support image: no body parser, its bytes read raw (`readRawBody`)
    {
      matcher: SUPPORT_DESK_PATHS.attachments,
      methods: ["POST"],
      bodyParser: false,
    },
    // docs/27 M7: a mailbox change (a local part, a name, a password), its exact bytes signed
    {
      matcher: MAILBOX_PATHS.mailboxes,
      methods: ["POST"],
      bodyParser: { sizeLimit: MAILBOX_MAX_BYTES, preserveRawBody: true },
    },
    // docs/27 M6: a forwarding change (an address and an id), held to 2 KB
    {
      matcher: EMAIL_FORWARDING_PATHS.forwarding,
      methods: ["POST"],
      bodyParser: { sizeLimit: EMAIL_FORWARDING_MAX_BYTES, preserveRawBody: true },
    },
    // docs/27 M1: SES's events through SNS (text/plain JSON), signature checked in the route
    {
      matcher: SES_EVENTS_PATH,
      methods: ["POST"],
      bodyParser: { sizeLimit: 300 * 1024 },
      middlewares: [rateLimit(() => CP_RATE_LIMIT_PROFILES.tenant_api)],
    },
    // docs/27 M6: SES's receipt notifications (the message itself lies in S3), checked in the route
    {
      matcher: SES_INBOUND_PATH,
      methods: ["POST"],
      bodyParser: { sizeLimit: 300 * 1024 },
      middlewares: [rateLimit(() => CP_RATE_LIMIT_PROFILES.tenant_api)],
    },
    // adr/0036 Ek 2026-12-11: the shared Resend account's reports; Svix signs the exact bytes
    {
      matcher: RESEND_EVENTS_PATH,
      methods: ["POST"],
      bodyParser: { sizeLimit: 256 * 1024, preserveRawBody: true },
      middlewares: [rateLimit(() => CP_RATE_LIMIT_PROFILES.tenant_api)],
    },
    // The local redirect page's lookup (adr/0091 addendum): per address, before any read
    {
      matcher: `${SHOP_ENTRY_PATH}/*`,
      methods: ["GET"],
      middlewares: [rateLimit(() => CP_RATE_LIMIT_PROFILES.shop_entry)],
    },
    // adr/0094 Ek 2026-12-11 §5: the shop's staff directory, its exact bytes signed
    {
      matcher: STAFF_DIRECTORY_PATH,
      methods: ["PUT"],
      bodyParser: { sizeLimit: STAFF_DIRECTORY_MAX_BYTES, preserveRawBody: true },
    },
    // …and the staff app's entry gate: an address and a code, 1 KB
    ...[APP_ENTRY_PATHS.code, APP_ENTRY_PATHS.shops].map((matcher) => ({
      matcher,
      methods: ["POST" as const],
      bodyParser: { sizeLimit: APP_ENTRY_MAX_BYTES },
    })),
    ...APP_ENTRY_ROUTE_MIDDLEWARES,
    ...CP_ROUTE_MIDDLEWARES,
    ...TENANT_ROUTE_MIDDLEWARES,
    ...VAULT_ROUTE_MIDDLEWARES,
    ...FLEET_ROUTE_MIDDLEWARES,
    ...AI_ROUTE_MIDDLEWARES,
    ...SUPPORT_ROUTE_MIDDLEWARES,
    ...MAILBOX_ROUTE_MIDDLEWARES,
    ...APPEARANCE_ROUTE_MIDDLEWARES,
    ...PUSH_ROUTE_MIDDLEWARES,
  ],
})
