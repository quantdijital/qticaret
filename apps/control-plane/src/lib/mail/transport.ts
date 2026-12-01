import { createHash } from "node:crypto"
import { parseEnv } from "../env"
import { smtpSettingsOf } from "./env"
import { headerText } from "./headers"
import { createSmtpTransport } from "./smtp"

export { headerText }

/**
 * Where the control plane's e-mail leaves (adr/0061 Ek C4): Mailpit's send
 * API on a developer's machine, the owners' SMTP server once deployed
 * (`smtp.ts`; required there, mail/env.ts). A minimal copy of the shop's
 * transport (apps/backend lib/messaging/email): that one rides the shop's
 * HTTP client (retries, breaker, safe fetch), which stays in the shop. No
 * body, recipient or secret is ever logged.
 */

export interface OutgoingEmail {
  to: string
  subject: string
  text: string
  html: string
  /** Our template's name. */
  template: string
}

export interface EmailTransport {
  readonly name: "mailpit" | "smtp"
  send: (email: OutgoingEmail) => Promise<void>
}

const SEND_TIMEOUT_MS = 10_000

/** Mailpit's HTTP send endpoint (`POST /api/v1/send`, v1.31.4, as the shop's). */
export function createMailpitTransport(baseUrl: string, from: string): EmailTransport {
  const url = new URL("/api/v1/send", baseUrl)
  return {
    name: "mailpit",
    send: async (email) => {
      const answer = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          From: { Email: from, Name: "Quant Ticaret" },
          To: [{ Email: email.to }],
          Subject: headerText(email.subject, 998),
          Text: email.text,
          HTML: email.html,
          Headers: { "X-Qt-Template": email.template },
          Tags: [email.template.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64)],
        }),
        redirect: "error",
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      })
      if (!answer.ok) {
        throw new Error(`mailpit answered ${String(answer.status)}`)
      }
    },
  }
}

let shared: { key: string; transport: EmailTransport | null } | undefined

function transportOf(env: ReturnType<typeof parseEnv>): EmailTransport | null {
  if (env.EMAIL_TRANSPORT === "mailpit" && env.MAILPIT_URL && env.EMAIL_FROM) {
    return createMailpitTransport(env.MAILPIT_URL, env.EMAIL_FROM)
  }
  const smtp = smtpSettingsOf(env)
  return smtp ? createSmtpTransport(smtp) : null
}

/** The control plane's transport; null when e-mail is off (`EMAIL_TRANSPORT` unset, local only). */
export function emailTransport(): EmailTransport | null {
  const env = parseEnv()
  // The settings key the cached transport; the password by its hash, in memory only
  const key = [
    env.EMAIL_TRANSPORT,
    env.MAILPIT_URL,
    env.EMAIL_FROM,
    env.EMAIL_SMTP_HOST,
    env.EMAIL_SMTP_PORT,
    env.EMAIL_SMTP_USER,
    createHash("sha256")
      .update(env.EMAIL_SMTP_PASSWORD ?? "")
      .digest("hex"),
  ].join("|")
  if (shared?.key !== key) {
    shared = { key, transport: transportOf(env) }
  }
  return shared.transport
}
