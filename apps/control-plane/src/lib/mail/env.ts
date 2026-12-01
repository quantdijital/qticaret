import { z } from "@medusajs/framework/zod"
import { isLocalEnv } from "@qticaret/server-kit"

/**
 * The control plane's own e-mail (adr/0061 Ek C4: staff invitations, 2FA
 * resets, the shop owner's invitation, billing reminders), part of its env
 * schema (lib/env.ts). `EMAIL_TRANSPORT`: `mailpit` on a developer's machine
 * (its HTTP send API), `smtp` once deployed (the owners' own mail server,
 * docs/27; no SaaS). Unset in development and test: nothing is sent and an
 * invitation's link is handed to whoever made it. Deployed, `smtp` with all
 * its settings is required: the process refuses to start without them.
 */
export const EMAIL_ENV = {
  EMAIL_TRANSPORT: z.enum(["mailpit", "smtp"]).optional(),
  MAILPIT_URL: z.url({ protocol: /^https?$/ }).optional(),
  EMAIL_FROM: z.email().max(254).optional(),
  // The mail server's name, as its certificate names it (never an address:
  // the certificate is checked against it)
  EMAIL_SMTP_HOST: z
    .string()
    .max(253)
    .regex(
      /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/i,
      "must be a host name (mail.example.com)"
    )
    .optional(),
  // 465: TLS from the first byte; 587: STARTTLS, required. Nothing in the clear
  EMAIL_SMTP_PORT: z.enum(["465", "587"], { error: "must be 465 or 587" }).optional(),
  EMAIL_SMTP_USER: z.string().min(1).max(254).optional(),
  EMAIL_SMTP_PASSWORD: z.string().min(1).max(256).optional(),
}

type MailEnv = { [K in keyof typeof EMAIL_ENV]?: string | undefined } & {
  NODE_ENV?: string | undefined
}

export const SMTP_REQUIRED = [
  "EMAIL_FROM",
  "EMAIL_SMTP_HOST",
  "EMAIL_SMTP_PORT",
  "EMAIL_SMTP_USER",
  "EMAIL_SMTP_PASSWORD",
] as const

/** The cross-variable rules, added to the control plane's schema; messages name variables only. */
export function checkEmailEnv(env: MailEnv, issue: (path: string, message: string) => void) {
  const deployed = !isLocalEnv({ NODE_ENV: env.NODE_ENV })
  if (env.EMAIL_TRANSPORT === "mailpit" && (deployed || env.MAILPIT_URL === undefined)) {
    issue(
      "EMAIL_TRANSPORT",
      "mailpit needs MAILPIT_URL and is not allowed on staging or production"
    )
  }
  if (deployed && env.EMAIL_TRANSPORT === undefined) {
    issue("EMAIL_TRANSPORT", "must be smtp outside development and test")
  }
  if (env.EMAIL_TRANSPORT === "smtp" || (deployed && env.EMAIL_TRANSPORT === undefined)) {
    for (const name of SMTP_REQUIRED) {
      if (env[name] === undefined) {
        issue(name, "is required with EMAIL_TRANSPORT=smtp")
      }
    }
  } else if (env.EMAIL_TRANSPORT !== undefined && env.EMAIL_FROM === undefined) {
    issue("EMAIL_FROM", "is required with EMAIL_TRANSPORT")
  }
}

export interface SmtpSettings {
  host: string
  port: 465 | 587
  user: string
  password: string
  from: string
}

/** The SMTP settings when `EMAIL_TRANSPORT=smtp` and all are set (the schema made sure), else null. */
export function smtpSettingsOf(env: MailEnv): SmtpSettings | null {
  const { EMAIL_SMTP_HOST, EMAIL_SMTP_PORT, EMAIL_SMTP_USER, EMAIL_SMTP_PASSWORD } = env
  if (
    env.EMAIL_TRANSPORT !== "smtp" ||
    !env.EMAIL_FROM ||
    !EMAIL_SMTP_HOST ||
    !EMAIL_SMTP_USER ||
    !EMAIL_SMTP_PASSWORD ||
    (EMAIL_SMTP_PORT !== "465" && EMAIL_SMTP_PORT !== "587")
  ) {
    return null
  }
  return {
    host: EMAIL_SMTP_HOST.toLowerCase(),
    port: EMAIL_SMTP_PORT === "465" ? 465 : 587,
    user: EMAIL_SMTP_USER,
    password: EMAIL_SMTP_PASSWORD,
    from: env.EMAIL_FROM,
  }
}
