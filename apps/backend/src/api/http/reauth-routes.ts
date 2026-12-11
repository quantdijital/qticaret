import type { MedusaRequest } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { STAFF_ROLES_MODULE } from "../../modules/staff-roles"
import type StaffRolesModuleService from "../../modules/staff-roles/service"
import { requireReauth, requireStrictReauth, signInCodeOnce } from "./reauth"
import { endOwnWindows } from "./reauth-window"
import { noteMfaChange } from "./mfa-notice"
import { piiReveals } from "./pii-reveal-limit"
import { endOtherAppSessionsBefore } from "./staff-app-session"

const param = (req: MedusaRequest, name: string) =>
  (req.params as Record<string, string | undefined>)[name] ?? ""

const body = (req: MedusaRequest) => (req.body ?? {}) as Record<string, unknown>

const isOwner = async (req: MedusaRequest, userId: string) =>
  (await req.scope.resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE).roleOf(userId)) === "owner"

/**
 * Accounts whose keys are a strict change (adr/0040 Ek 2026-12-07): the
 * ones money is taken through, and the shop's own mail and SMS senders
 * (whoever holds them writes to shoppers in the shop's name, codes and
 * password links included; security review 2026-12-07 M1).
 */
export const STRICT_CREDENTIAL_PROVIDERS: readonly string[] = ["paytr", "iyzico", "smtp", "netgsm"]

const strictAccount = (req: MedusaRequest) =>
  STRICT_CREDENTIAL_PROVIDERS.includes(param(req, "provider"))

const ownerChange = async (req: MedusaRequest) =>
  body(req)["role"] === "owner" || (await isOwner(req, param(req, "id")))

// One's own 2FA factor that is on (a setup left half-way is dropped without a proof)
const enabledFactor = async (req: MedusaRequest) => {
  const factor = await req.scope
    .resolve(Modules.AUTH)
    .retrieveAuthMfa(param(req, "id"), { select: ["status"] })
    .catch(() => null)
  return factor?.status === "enabled"
}

/**
 * F12.6 (adr/0040 §3; adr/0027's second verification): the changes a staff
 * member proves themselves again for, in the request itself: what a stolen
 * session could use to reach the shop's money or data, or to keep its hold. The route's
 * section and member come from Express's own parameters: decoded, as the
 * route reads them. adr/0040 Ek 2026-12-07: one proof covers the session's
 * next quarter hour; the strict ones (`requireStrictReauth`: payment, mail
 * and SMS accounts, the bank account, a new API key, webhooks' addresses
 * and secrets, invitations, an owner made or unmade, 2FA turned off or its
 * codes made anew) ask a fresh proof every time, with 2FA on its code.
 */
export const REAUTH_ROUTES = [
  // The shop's provider accounts: details, merchant number, test mode, or gone.
  // Payment, mail and SMS accounts are strict: the shop's money and its voice
  {
    matcher: "/admin/integrations/credentials/:provider",
    methods: ["POST" as const, "DELETE" as const],
    middlewares: [requireReauth((req) => !strictAccount(req)), requireStrictReauth(strictAccount)],
  },
  // A new key reaches the shop's data from outside; so does a hook's address
  // and its signing secret (all strict, security review 2026-12-07 M2)
  {
    matcher: "/admin/api-access",
    methods: ["POST" as const],
    middlewares: [requireStrictReauth()],
  },
  { matcher: "/admin/webhooks", methods: ["POST" as const], middlewares: [requireStrictReauth()] },
  // A new signing secret: whoever holds it can sign as the shop
  {
    matcher: "/admin/webhooks/:id/rotate-secret",
    methods: ["POST" as const],
    middlewares: [requireStrictReauth()],
  },
  {
    matcher: "/admin/webhooks/:id",
    methods: ["POST" as const],
    middlewares: [requireStrictReauth((req) => body(req)["url"] !== undefined)],
  },
  // Where shoppers' transfers go; the team's 2FA turned off: both strict
  {
    matcher: "/admin/platform-settings/:section",
    methods: ["POST" as const],
    middlewares: [
      requireStrictReauth(
        (req) =>
          param(req, "section") === "bank_transfer" ||
          (param(req, "section") === "security" && body(req)["staff_mfa_required"] === false)
      ),
    ],
  },
  // Someone new on the team: their access outlives the session that asked.
  // A resend hands out a fresh link too, an expired invitation's included (strict, M2)
  ...["/admin/staff/invites", "/admin/staff/invites/:id/resend"].map((matcher) => ({
    matcher,
    methods: ["POST" as const],
    middlewares: [requireStrictReauth()],
  })),
  // An owner made or unmade, an owner taken off (strict), a member's 2FA reset (strict: 2FA off)
  {
    matcher: "/admin/staff/members/:id",
    methods: ["POST" as const],
    middlewares: [requireStrictReauth(ownerChange)],
  },
  {
    matcher: "/admin/staff/members/:id",
    methods: ["DELETE" as const],
    middlewares: [requireStrictReauth((req) => isOwner(req, param(req, "id")))],
  },
  {
    matcher: "/admin/staff/members/:id/reset-mfa",
    methods: ["POST" as const],
    middlewares: [requireStrictReauth()],
  },
  // A customer's full tax id: ordinary (the window covers it), but a bounded
  // number per member (security review 2026-12-07 L4)
  {
    matcher: "/admin/customers/:id/billing-profile/reveal",
    methods: ["POST" as const],
    middlewares: [requireReauth(), piiReveals],
  },
  // One's own 2FA set up: without it, a stolen session would enrol its own
  // app and prove itself with that app's codes ever after. There is no
  // factor yet, so the proof is the password (strict: with a factor on,
  // its code, so a password never enrols a second app)
  {
    matcher: "/auth/mfa/factors/:id/verify",
    methods: ["POST" as const],
    middlewares: [requireStrictReauth(), noteMfaChange("enabled"), endOwnWindows],
  },
  // New recovery codes: a stolen session would mint its own and prove itself
  // with them, the strict changes included: strict. Right after the setup,
  // its own code proves it (the panel sends it)
  {
    matcher: "/auth/mfa/recovery-codes",
    methods: ["POST" as const],
    middlewares: [requireStrictReauth()],
  },
  // One's own 2FA turned off (a setup left half-way is dropped without it)
  {
    matcher: "/auth/mfa/factors/:id",
    methods: ["DELETE" as const],
    middlewares: [
      requireStrictReauth(enabledFactor),
      noteMfaChange("disabled"),
      endOwnWindows,
      // Their other app sessions too, the asking one kept (security review of PR #735, O1)
      endOtherAppSessionsBefore("mfa_disabled", enabledFactor),
    ],
  },
  // A sign-in's app code: once, and never again for a step-up
  {
    matcher: "/auth/mfa/challenges/:id/verify",
    methods: ["POST" as const],
    middlewares: [signInCodeOnce],
  },
]
