import { randomUUID } from "node:crypto"
import { createTransport } from "nodemailer"
import type { SmtpSettings } from "./env"
import { headerText } from "./headers"
import type { EmailTransport, OutgoingEmail } from "./transport"

/**
 * The control plane's e-mail once deployed: the owners' own mail server
 * (docs/27, no SaaS), with nodemailer, as the shop's SMTP transport
 * (apps/backend lib/messaging/email/smtp.ts) sets it up: TLS always
 * (implicit on 465, STARTTLS required on 587), the certificate checked
 * against the configured name with no way to turn that off, TLS 1.2 at
 * least, short waits, no file or URL reads, nodemailer's logger off. The
 * host is ours (env), not a shop's, so the shop's SSRF pinning is not
 * needed here. One connection per message, no retry: a failed send is
 * the caller's to show (an owner invitation's "send again").
 *
 * A failure is thrown as a stable code (`mail.smtp_auth`, ...), never the
 * server's reply, which may quote the recipient.
 */

const TIMEOUTS = { connection: 10_000, greeting: 10_000, socket: 30_000 }

/** For tests only (never from env): another port, a private CA to trust. */
export interface SmtpTestSeams {
  port?: number
  ca?: string
}

const domainOf = (address: string): string => {
  const domain = address.slice(address.lastIndexOf("@") + 1).toLowerCase()
  return /^[a-z0-9.-]{1,253}$/.test(domain) ? domain : "localhost"
}

// An address alone: no display name, no line break, nothing nodemailer would read as a list
const ADDRESS = /^[^\s@<>,;:"()[\]\\]{1,64}@[^\s@<>,;:"()[\]\\]{1,253}$/

/** What nodemailer is given; the EHLO name is the sender's domain, never this machine's name. */
export function smtpOptions(settings: SmtpSettings, seams: SmtpTestSeams = {}) {
  // Security review L2: a seam outside the tests is a mistake; refuse it
  if ((seams.port !== undefined || seams.ca !== undefined) && process.env["NODE_ENV"] !== "test") {
    throw Object.assign(new Error("mail.smtp_seam"), { code: "mail.smtp_seam" })
  }
  return {
    host: settings.host,
    port: seams.port ?? settings.port,
    name: domainOf(settings.from),
    secure: settings.port === 465,
    requireTLS: settings.port !== 465,
    auth: { user: settings.user, pass: settings.password },
    tls: {
      minVersion: "TLSv1.2" as const,
      rejectUnauthorized: true,
      servername: settings.host,
      ...(seams.ca ? { ca: seams.ca } : {}),
    },
    connectionTimeout: TIMEOUTS.connection,
    greetingTimeout: TIMEOUTS.greeting,
    socketTimeout: TIMEOUTS.socket,
    logger: false,
    debug: false,
    disableFileAccess: true,
    disableUrlAccess: true,
  }
}

const KINDS: Record<string, string> = {
  EAUTH: "auth",
  ETLS: "tls",
  ECONNECTION: "connection",
  ETIMEDOUT: "connection",
  ESOCKET: "connection",
  EDNS: "connection",
  EMESSAGE: "message",
}

/** The failure as a stable key: nothing the server said, nothing of the message. */
export function smtpFailure(error: unknown): Error {
  const code =
    error !== null && typeof error === "object" ? (error as { code?: unknown }).code : undefined
  const text =
    error !== null && typeof error === "object" ? (error as { message?: unknown }).message : ""
  // A certificate nobody vouches for comes back as a socket error
  const tls =
    typeof text === "string" && /certificate|self[- ]signed|SSL|TLS|altnames/i.test(text)
      ? "tls"
      : undefined
  // Security review L1: an envelope refusal is the recipient's only at RCPT TO;
  // at MAIL FROM it is our sender's (the control plane's settings)
  const command =
    error !== null && typeof error === "object" ? (error as { command?: unknown }).command : ""
  const envelope =
    code === "EENVELOPE"
      ? typeof command === "string" && /^RCPT TO/i.test(command)
        ? "recipient"
        : "sender"
      : undefined
  const kind = tls ?? envelope ?? (typeof code === "string" ? KINDS[code] : undefined) ?? "failed"
  return Object.assign(new Error(`mail.smtp_${kind}`), { code: `mail.smtp_${kind}` })
}

export function smtpMessage(email: OutgoingEmail, from: string) {
  const to = headerText(email.to, 320)
  if (!ADDRESS.test(to) || !ADDRESS.test(from)) {
    throw Object.assign(new Error("mail.smtp_address"), { code: "mail.smtp_address" })
  }
  return {
    from: { name: "Quant Ticaret", address: from },
    to: { name: "", address: to },
    subject: headerText(email.subject, 998),
    text: email.text,
    html: email.html,
    messageId: `<${randomUUID()}@${domainOf(from)}>`,
    headers: { "X-Qt-Template": headerText(email.template, 64) },
    disableFileAccess: true,
    disableUrlAccess: true,
  }
}

export function createSmtpTransport(
  settings: SmtpSettings,
  seams: SmtpTestSeams = {}
): EmailTransport {
  return {
    name: "smtp",
    send: async (email) => {
      const message = smtpMessage(email, settings.from)
      const transporter = createTransport(smtpOptions(settings, seams))
      try {
        await transporter.sendMail(message)
      } catch (error) {
        throw smtpFailure(error)
      } finally {
        transporter.close()
      }
    },
  }
}
