import { parseEnv } from "../../env"
import type { Env } from "../../env"
import { logger } from "../../logging"
import { aiGatewayEndpoint } from "../../control-plane/ai-gateway"
import { createRelayTransport } from "./relay"
import { createMailpitTransport, createResendTransport } from "./transports"
import type { EmailTransport } from "./transports"
import { registerProcessCache } from "../../cache/process-caches"

export {
  RESEND_URL,
  createMailpitTransport,
  createResendTransport,
  headerText,
  mailbox,
} from "./transports"
export type { EmailTransport, OutgoingEmail } from "./transports"

/**
 * The instance's name on what it sends (its backend's host): Resend reports
 * every send of an account to each of its webhooks, and keeps idempotency
 * keys per account, so a send carries it and a report without it is not ours.
 */
export function tenantTag(env: Env = parseEnv()): string {
  const host = env.BACKEND_URL ? new URL(env.BACKEND_URL).host : "local"
  return host.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 200)
}

function build(env: Env): EmailTransport | null {
  if (env.EMAIL_TRANSPORT === "resend" && env.RESEND_API_KEY) {
    return createResendTransport(env.RESEND_API_KEY, {
      tenant: tenantTag(env),
      ...(env.RESEND_BASE_URL ? { baseUrl: env.RESEND_BASE_URL } : {}),
    })
  }
  if (env.EMAIL_TRANSPORT === "relay") {
    // docs/27 M1: the control plane's SES relay, signed with this shop's key
    const endpoint = aiGatewayEndpoint()
    return endpoint ? createRelayTransport(endpoint) : null
  }
  if (env.EMAIL_TRANSPORT === "relay") {
    // docs/27 M1: the control plane's SES relay, signed with this shop's key
    const endpoint = aiGatewayEndpoint()
    return endpoint ? createRelayTransport(endpoint) : null
  }
  if (env.EMAIL_TRANSPORT === "mailpit" && env.MAILPIT_URL) {
    return createMailpitTransport(env.MAILPIT_URL)
  }
  return null
}

let shared: { key: string; transport: EmailTransport | null } | undefined
// A new transport per spec file of a bundled test run
registerProcessCache(() => {
  shared = undefined
})

/**
 * The instance's e-mail transport (adr/0036), built once per setting; null
 * when e-mail is off (`EMAIL_TRANSPORT` unset), and nothing is sent. That
 * is the platform's setting, not the shop's: the operator is told by an
 * error log with a stable event to alert on, once per setting; the shop's
 * panel says only that its e-mails do not go out (docs/06 principle 10).
 */
export function emailTransport(): EmailTransport | null {
  const env = parseEnv()
  const key = [
    env.EMAIL_TRANSPORT,
    env.MAILPIT_URL,
    env.RESEND_BASE_URL,
    env.BACKEND_URL,
    env.CONTROL_PLANE_URL,
    env.TENANT_ID,
  ].join("|")
  if (shared?.key !== key) {
    shared = { key, transport: build(env) }
    if (!shared.transport) {
      logger.error({ event: "messaging.email_transport_missing" })
    }
  }
  return shared.transport
}

/** The platform's sender address, until the shop's own domain is verified (N6). */
export const platformSender = (): string | null => parseEnv().EMAIL_FROM ?? null
