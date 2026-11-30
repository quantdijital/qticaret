import { createHash } from "node:crypto"
import { z } from "@medusajs/framework/zod"
import { isLocalEnv } from "@qticaret/server-kit"
import {
  MAILBOX_EXTRA_PRICE_DEFAULT,
  MAILBOX_QUOTA_MB_DEFAULT,
  MAILBOX_SENDS_PER_HOUR_DEFAULT,
} from "@qticaret/types/control-plane"
import { createFakeMailboxProvider } from "./fake"
import type { FakeMailboxProvider } from "./fake"
import { createMailcowProvider } from "./mailcow"
import type { MailboxProvider } from "./provider"

/**
 * The mailboxes' variables (docs/27 M7), part of the control plane's env
 * schema (lib/env.ts). `CP_MAILBOX_PROVIDER`: `mailcow` (our Mailcow, its
 * URL and API key below), `fake` (in memory: tests and a developer's
 * machine), unset: mailboxes are not offered (the panel's card says so).
 * The limits are the platform's: a mailbox's size, its hourly sending
 * limit (a taken account's spam stays small) and an extra one's monthly
 * price. The key lives here only; a shop never holds it.
 */
export const MAILBOX_ENV = {
  CP_MAILBOX_PROVIDER: z.enum(["mailcow", "fake"]).optional(),
  MAILCOW_URL: z
    .string()
    .regex(/^https:\/\/[a-z0-9.-]+(:\d+)?$/, "must be https://host, no path")
    .optional(),
  MAILCOW_API_KEY: z
    .string()
    .regex(/^[A-Za-z0-9-]{16,128}$/, "must be a Mailcow API key")
    .optional(),
  // The MX host shops point at and the web mail they open, when not MAILCOW_URL's
  MAILCOW_MX_HOST: z
    .string()
    .regex(/^[a-z0-9.-]+$/)
    .optional(),
  // The panel opens it in a new tab: https only (security review, BİLGİ)
  MAILCOW_WEBMAIL_URL: z.url({ protocol: /^https$/ }).optional(),
  CP_MAILBOX_QUOTA_MB: z.coerce.number().int().min(256).max(102_400).optional(),
  CP_MAILBOX_SENDS_PER_HOUR: z.coerce.number().int().min(1).max(10_000).optional(),
  // Kuruş a month
  CP_MAILBOX_EXTRA_PRICE: z.coerce.number().int().min(0).max(10_000_000).optional(),
}

type MailboxEnv = { [K in keyof typeof MAILBOX_ENV]?: string | number | undefined } & {
  NODE_ENV?: string | undefined
}

/** The cross-variable rules, added to the control plane's schema; messages name variables only. */
export function checkMailboxEnv(env: MailboxEnv, issue: (path: string, message: string) => void) {
  if (env.CP_MAILBOX_PROVIDER === "fake" && !isLocalEnv({ NODE_ENV: env.NODE_ENV })) {
    issue("CP_MAILBOX_PROVIDER", "fake is allowed on development and test only")
  }
  if (env.CP_MAILBOX_PROVIDER === "mailcow") {
    for (const name of ["MAILCOW_URL", "MAILCOW_API_KEY"] as const) {
      if (env[name] === undefined) {
        issue(name, "is required with CP_MAILBOX_PROVIDER=mailcow")
      }
    }
  }
}

export interface MailboxSetup {
  provider: MailboxProvider
  quotaMb: number
  sendsPerHour: number
  /** Kuruş a month. */
  extraPrice: number
}

let cached: { key: string; setup: MailboxSetup | null } | undefined
let fake: FakeMailboxProvider | undefined

/** The process's fake provider (`CP_MAILBOX_PROVIDER=fake`): the tests read what it holds. */
export function fakeMailboxProvider(): FakeMailboxProvider {
  fake ??= createFakeMailboxProvider()
  return fake
}

/** Tests only: a new fake and a new reading of the environment. */
export function resetMailboxSetup(): void {
  cached = undefined
  fake = undefined
}

const NAMES = [
  "CP_MAILBOX_PROVIDER",
  "MAILCOW_URL",
  "MAILCOW_API_KEY",
  "MAILCOW_MX_HOST",
  "MAILCOW_WEBMAIL_URL",
  "CP_MAILBOX_QUOTA_MB",
  "CP_MAILBOX_SENDS_PER_HOUR",
  "CP_MAILBOX_EXTRA_PRICE",
] as const

const value = (env: NodeJS.ProcessEnv, name: string): string | undefined => {
  const raw = env[name]?.trim()
  return raw === undefined || raw === "" ? undefined : raw
}

const numberOr = (raw: string | undefined, fallback: number): number => {
  const parsed = Number(raw)
  return raw !== undefined && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback
}

/** The provider and the platform's limits, or null when mailboxes are not offered here. */
export function mailboxSetup(env: NodeJS.ProcessEnv = process.env): MailboxSetup | null {
  // A digest, so the API key is not kept a second time in the clear
  const key = createHash("sha256")
    .update(JSON.stringify(NAMES.map((name) => value(env, name) ?? null)))
    .digest("hex")
  if (cached?.key === key) {
    return cached.setup
  }
  const mode = value(env, "CP_MAILBOX_PROVIDER")
  const url = value(env, "MAILCOW_URL")
  const apiKey = value(env, "MAILCOW_API_KEY")
  let provider: MailboxProvider | null = null
  if (mode === "fake") {
    provider = fakeMailboxProvider()
  } else if (mode === "mailcow" && url && apiKey) {
    provider = createMailcowProvider({
      url,
      apiKey,
      mxHost: value(env, "MAILCOW_MX_HOST"),
      webmailUrl: value(env, "MAILCOW_WEBMAIL_URL"),
    })
  }
  const setup: MailboxSetup | null = provider
    ? {
        provider,
        quotaMb: numberOr(value(env, "CP_MAILBOX_QUOTA_MB"), MAILBOX_QUOTA_MB_DEFAULT),
        sendsPerHour: numberOr(
          value(env, "CP_MAILBOX_SENDS_PER_HOUR"),
          MAILBOX_SENDS_PER_HOUR_DEFAULT
        ),
        extraPrice: numberOr(value(env, "CP_MAILBOX_EXTRA_PRICE"), MAILBOX_EXTRA_PRICE_DEFAULT),
      }
    : null
  cached = { key, setup }
  return setup
}
