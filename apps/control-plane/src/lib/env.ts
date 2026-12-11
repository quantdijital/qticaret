import { z } from "@medusajs/framework/zod"
import { APP_REVIEW_ENV, checkAppReviewEnv } from "./app-entry/review"
import { CP_PUSH_ENV, checkCpPushEnv } from "./cp-push/vapid"
import { parseTenantApiHosts } from "./fleet/push-target"
import { EDGE_ENV, checkEdgeEnv } from "./domains/edge-env"
import { parseRoutingTarget } from "./domains/verification"
import { SHOP_DOMAINS_ENV, checkShopDomainsEnv } from "./tenants/domain-env"
import { EMAIL_FORWARDING_ENV } from "./email-forwarding/env"
import { EMAIL_RELAY_ENV, checkEmailRelayEnv } from "./email-relay/env"
import { EMAIL_ENV, checkEmailEnv } from "./mail/env"
import { MAILBOX_ENV, checkMailboxEnv } from "./mailbox/env"
import { DOCKER_PROVISIONER_ENV, checkDockerProvisionerEnv } from "./provisioning/docker-env"
import { localAdminUrlProblem } from "./provisioning/local/admin-url"
import { LOCAL_POOLER_ENV } from "./provisioning/local/database-urls"
import { LOCAL_SPLIT_ENV } from "./provisioning/local/shop-processes"
import { SHOP_DATABASE_ENV } from "./provisioning/role-limits"
import { localControlPlaneUrlProblem } from "./provisioning/local/control-plane-url"
import {
  EnvValidationError,
  isLocalEnv,
  key256,
  nodeEnv,
  originList,
  parseEnvWith,
  secret,
} from "@qticaret/server-kit"
import { EscrowError, parseAgeRecipients } from "@qticaret/server-kit/escrow"
import { parseStaffAppOrigins } from "@qticaret/types/control-plane"

/**
 * The control plane's environment (adr/0061), validated once at startup: a
 * missing or malformed variable stops the process with a message naming
 * every problem by variable name, never by value (docs/04). Later tasks add
 * their keys here (provisioner). The control plane's signing key is not an
 * env value: it is made and kept sealed in the vault (Ek C8).
 */

export { EnvValidationError, isLocalEnv }

function routingTargetValid(cname?: string, addresses?: string): boolean {
  try {
    parseRoutingTarget(cname, addresses)
    return true
  } catch {
    return false
  }
}

const envSchema = z.object({
  // No default: an unset NODE_ENV must not quietly mean "development"
  NODE_ENV: nodeEnv,
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: "must be a postgres:// URL" }),
  // Sessions and rate limit counters shared by processes; required once deployed
  REDIS_URL: z.url({ protocol: /^rediss?$/, error: "must be a redis:// URL" }).optional(),
  // The control plane's panel (adr/0061 §1.3) is served from the same origin
  // once deployed; locally its dev server's origin
  ADMIN_CORS: originList,
  AUTH_CORS: originList,
  JWT_SECRET: secret,
  COOKIE_SECRET: secret,
  // Keyed hash of identities the control plane counts or looks up without
  // keeping them (a login's e-mail in the rate limiter)
  CP_HASH_KEY: key256,
  // Staff 2FA (adr/0061 §3.5): Medusa's MFA seals each TOTP secret with it.
  // Always required: 2FA is never optional here
  AUTH_MFA_ENCRYPTION_KEY: key256,
  // `off` lets a developer skip 2FA on this machine; refused anywhere else
  ADMIN_MFA: z.enum(["on", "off"]).optional(),
  // The local key-encryption key(s) of envelope encryption (adr/0061 §4.1):
  // 64 hex characters each, comma-separated, newest first while a rotation
  // runs. First user: a sole proprietor's TCKN (C7)
  CP_MASTER_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}(?:\s*,\s*[0-9a-fA-F]{64})*$/, "must list 64-hex-character keys"),
  // Escrow (adr/0061 §4.3, Ek C8): the offline `age` recipients a shop's
  // runtime secrets are sealed to, the backups' own (infra/backup). Public
  // keys only (`age1…`, comma-separated); the identity that opens them is
  // never on this machine: an age identity here is refused
  CP_ESCROW_RECIPIENTS: z.string().max(40_000),
  // The platform's domain and the fallback storefronts' (tenants/domain-env.ts)
  ...SHOP_DOMAINS_ENV,
  // F16.7: where a shop's own domain is to point (shown to its owner, and a
  // domain pointing there is `active`): the edge's host for a CNAME and its
  // addresses for an apex's A/AAAA records, comma-separated. Unset until the
  // server exists (F16): domains are proved, never `active`
  CP_DOMAIN_CNAME_TARGET: z
    .string()
    .max(253)
    .refine((value) => routingTargetValid(value, undefined), "must be a host name")
    .optional(),
  // The HTTP tests' DNS answers (lib/domains/dns.ts); test only
  CP_DNS_FAKE: z.string().max(20_000).optional(),
  CP_DOMAIN_A_TARGETS: z
    .string()
    .max(1000)
    .refine((value) => routingTargetValid(undefined, value), "must list IP addresses")
    .optional(),
  // adr/0061 Ek 2026-12-11: Cloudflare for SaaS. Both set: a proved custom
  // domain becomes a custom hostname of the zone (CNAME to
  // CP_DOMAIN_CNAME_TARGET, the fallback origin); both unset: off
  // (domains/edge-env.ts)
  ...EDGE_ENV,
  // The control plane's panel (apps/control-plane-panel): invitation links
  CP_PANEL_URL: z.url({ protocol: /^https?$/, error: "must be an http(s) URL" }),
  // E-mail (adr/0061 Ek C4): Mailpit on a developer's machine, the owners'
  // SMTP server once deployed (required there; mail/env.ts)
  ...EMAIL_ENV,
  // F15.3: per-IP limits a thousand times larger for load tests from one
  // machine (perIpScale); development, test and staging only
  LOAD_TEST: z.enum(["on", "off"]).optional(),
  // Ek C9: the internal hosts a shop's plan document may be pushed to (host
  // names or `.suffixes`, comma-separated; lib/fleet/push-target.ts). Unset:
  // only this machine in development and test, nowhere once deployed (the
  // shops pull)
  CP_TENANT_API_HOSTS: z
    .string()
    .max(4000)
    .refine((value) => {
      try {
        parseTenantApiHosts(value)
        return true
      } catch {
        return false
      }
    }, "must list host names or .suffixes")
    .optional(),
  // Ek C10: who sets a shop up (adr/0061 §6). `local` on a developer's
  // machine only (a real shop process and database here); `fake` in the
  // tests only; `docker` once deployed (F16.4; its variables and rules:
  // provisioning/docker-env.ts). Unset: no provisioning
  CP_PROVISIONER: z.enum(["local", "docker", "fake"]).optional(),
  // Ek C16 (adr/0061 §7): our own e-invoice for subscriptions. `off` (the
  // default, `SubscriptionInvoiceIssuer` `none`) until the company exists;
  // Paraşüt is named here when it comes
  CP_INVOICING: z.enum(["off"]).optional(),
  // Ek C10: the local provisioner's administrative connection to this
  // machine's Postgres (makes `qt_tenant_<slug>` and its role); local only
  CP_LOCAL_PG_ADMIN_URL: z
    .url({ protocol: /^postgres(ql)?$/, error: "must be a postgres:// URL" })
    .optional(),
  // Audit 3.2: how the local backup reaches the dev Postgres's `pg_dump` and
  // `psql` (infra/backup's `PG_EXEC`, split into words, run without a shell),
  // when not the default (this machine's tools, else the dev container).
  // Local only
  CP_LOCAL_PG_EXEC: z
    .string()
    .regex(/^[A-Za-z0-9_./:=@-]+(?: [A-Za-z0-9_./:=@-]+){1,15}$/, "must be a plain command")
    .optional(),
  // Ek C13: where a local shop reaches this control plane (its pull and its
  // usage report), when it is not the default `http://localhost:9100` (a
  // second copy on other ports, Ek C12). This machine only, a base URL; local only
  CP_LOCAL_CONTROL_PLANE_URL: z
    .url({ protocol: /^http$/, error: "must be an http:// URL" })
    .refine(
      (value) => localControlPlaneUrlProblem(value) === null,
      "must be a base URL on this machine (localhost, 127.0.0.1)"
    )
    .optional(),
  // adr/0091 §5: the shop roles' limits; a local pooler for the running shops (docs/08)
  ...SHOP_DATABASE_ENV,
  ...LOCAL_POOLER_ENV,
  ...LOCAL_SPLIT_ENV,
  // adr/0090, docs/27 M1: the e-mail relay (SES), its keys here only
  ...EMAIL_RELAY_ENV,
  // docs/27 M7: the mailboxes' provider (Mailcow), its key here only
  ...MAILBOX_ENV,
  ...EMAIL_FORWARDING_ENV,
  ...DOCKER_PROVISIONER_ENV,
  // adr/0094 Ek 2026-12-11: the staff app's origins (`capacitor://localhost`,
  // `https://localhost`, nothing else). Set: every shop is given them at its
  // next start (their CORS) and the entry gate (`/public/app-entry/*`)
  // answers them. Unset: the app's sign-in is off (the gate answers 404)
  STAFF_APP_ORIGINS: z
    .string()
    .max(200)
    .refine(
      (value) => parseStaffAppOrigins(value) !== null,
      "must list capacitor://localhost and/or https://localhost"
    )
    .optional(),
  // adr/0094 Ek 2026-12-11: platform staff push, the control plane's own VAPID pair
  ...CP_PUSH_ENV,
  // adr/0094 Ek §8: App Review's fixed entry code (lib/app-entry/review.ts); unset: off
  ...APP_REVIEW_ENV,
})

export type Env = z.infer<typeof envSchema>

/**
 * Ek C10: the local provisioner makes databases and processes on this
 * machine, so it boots on a developer's machine only, against a Postgres
 * here; the fake one exists for the tests; Docker's once deployed (F16.4).
 */
function provisionerIssues(env: Env, issue: (path: keyof Env, message: string) => void): void {
  const admin = env.CP_LOCAL_PG_ADMIN_URL
  // Refused here once deployed; the provisioner itself refuses anything but
  // development (a test run reads the developer's .env too, and never makes one)
  if (env.CP_PROVISIONER === "local" && !isLocalEnv(env)) {
    issue("CP_PROVISIONER", "local is allowed on development only")
  }
  if (env.CP_PROVISIONER === "local" && admin === undefined) {
    issue("CP_LOCAL_PG_ADMIN_URL", "is required with CP_PROVISIONER=local")
  }
  if (env.CP_PROVISIONER === "fake" && env.NODE_ENV !== "test") {
    issue("CP_PROVISIONER", "fake is allowed in tests only")
  }
  checkDockerProvisionerEnv(env, issue)
  if (admin !== undefined && !isLocalEnv(env)) {
    issue("CP_LOCAL_PG_ADMIN_URL", "is allowed on development and test only")
  }
  if (env.CP_LOCAL_PG_EXEC !== undefined && !isLocalEnv(env)) {
    issue("CP_LOCAL_PG_EXEC", "is allowed on development and test only")
  }
  if (env.CP_LOCAL_CONTROL_PLANE_URL !== undefined && !isLocalEnv(env)) {
    issue("CP_LOCAL_CONTROL_PLANE_URL", "is allowed on development and test only")
  }
  if (env.CP_LOCAL_PG_POOLER !== undefined && !isLocalEnv(env)) {
    issue("CP_LOCAL_PG_POOLER", "is allowed on development and test only")
  }
  if (env.CP_LOCAL_SHOP_SPLIT !== undefined && !isLocalEnv(env)) {
    issue("CP_LOCAL_SHOP_SPLIT", "is allowed on development and test only")
  }
  const problem = admin === undefined ? null : localAdminUrlProblem(admin)
  if (problem) {
    issue("CP_LOCAL_PG_ADMIN_URL", problem)
  }
}

const deployedEnvSchema = envSchema.superRefine((env, ctx) => {
  const deployed = !isLocalEnv(env)
  if (deployed && !env.REDIS_URL) {
    ctx.addIssue({
      code: "custom",
      path: ["REDIS_URL"],
      message: "is required outside development and test",
    })
  }
  // One key for two jobs: one leak breaks both (Ek C4, L8)
  const distinct = [
    "JWT_SECRET",
    "COOKIE_SECRET",
    "CP_HASH_KEY",
    "AUTH_MFA_ENCRYPTION_KEY",
  ] as const
  distinct.forEach((name, index) => {
    const earlier = distinct
      .slice(0, index)
      .find((other) => env[other].toLowerCase() === env[name].toLowerCase())
    if (earlier) {
      ctx.addIssue({ code: "custom", path: [name], message: `must differ from ${earlier}` })
    }
  })
  // Each master key differs from the other keys and from each other
  const masters = env.CP_MASTER_KEY.split(",").map((key) => key.trim().toLowerCase())
  const reused = distinct.find((other) => masters.includes(env[other].toLowerCase()))
  if (reused || new Set(masters).size !== masters.length) {
    ctx.addIssue({
      code: "custom",
      path: ["CP_MASTER_KEY"],
      message: reused ? `must differ from ${reused}` : "lists the same key twice",
    })
  }
  try {
    parseAgeRecipients(env.CP_ESCROW_RECIPIENTS, "CP_ESCROW_RECIPIENTS")
  } catch (error) {
    // The message names the variable, never a value
    const message = error instanceof EscrowError ? error.message : "is not a list of age recipients"
    ctx.addIssue({
      code: "custom",
      path: ["CP_ESCROW_RECIPIENTS"],
      message: message.replace(/^CP_ESCROW_RECIPIENTS /, ""),
    })
  }
  checkShopDomainsEnv(env, (path, message) => {
    ctx.addIssue({ code: "custom", path: [path], message })
  })
  if (env.ADMIN_MFA === "off" && deployed) {
    ctx.addIssue({
      code: "custom",
      path: ["ADMIN_MFA"],
      message: "off is allowed on development and test only",
    })
  }
  if (deployed && !env.CP_PANEL_URL.startsWith("https://")) {
    ctx.addIssue({
      code: "custom",
      path: ["CP_PANEL_URL"],
      message: "must be https outside development and test",
    })
  }
  checkEmailEnv(env, (path, message) => {
    ctx.addIssue({ code: "custom", path: [path], message })
  })
  checkEmailRelayEnv(env, (path, message) => {
    ctx.addIssue({ code: "custom", path: [path], message })
  })
  checkMailboxEnv(env, (path, message) => {
    ctx.addIssue({ code: "custom", path: [path], message })
  })
  checkCpPushEnv(env, (path, message) => {
    ctx.addIssue({ code: "custom", path: [path], message })
  })
  checkAppReviewEnv(env, (path, message) => {
    ctx.addIssue({ code: "custom", path: [path], message })
  })
  checkEdgeEnv(env, (path, message) => {
    ctx.addIssue({ code: "custom", path: [path], message })
  })
  provisionerIssues(env, (path, message) => {
    ctx.addIssue({ code: "custom", path: [path], message })
  })
  // F16.7 review L6: the tests' fake DNS is read under NODE_ENV=test only; refused elsewhere too
  if (env.CP_DNS_FAKE !== undefined && env.NODE_ENV !== "test") {
    ctx.addIssue({ code: "custom", path: ["CP_DNS_FAKE"], message: "is allowed on test only" })
  }
  if (env.LOAD_TEST === "on" && !(isLocalEnv(env) || env.NODE_ENV === "staging")) {
    ctx.addIssue({
      code: "custom",
      path: ["LOAD_TEST"],
      message: "is allowed on development, test and staging only",
    })
  }
})

export function parseEnv(source: Record<string, string | undefined> = process.env): Env {
  // Blank values count as missing; only schema keys are read
  return parseEnvWith(Object.keys(envSchema.shape), deployedEnvSchema, source)
}
