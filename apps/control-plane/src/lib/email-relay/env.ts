import { createHash } from "node:crypto"
import { z } from "@medusajs/framework/zod"
import { isLocalEnv } from "@qticaret/server-kit"
import type { EmailStream } from "@qticaret/types/control-plane"
import { createSesClient } from "./ses-client"
import { createFakeSes } from "./ses-fake"
import type { FakeSes } from "./ses-fake"
import type { SesAccount, SesApi } from "./ses-api"

/**
 * The e-mail relay's variables (adr/0090 §2, docs/27 M1), part of the
 * control plane's env schema (lib/env.ts). `CP_EMAIL_SES`: `aws` (the real
 * SES, its keys below), `fake` (in memory: tests and a developer's
 * machine), unset: the relay answers `unavailable` and nothing is set up.
 * The AWS keys live here only: a shop never holds one (adr/0090 §3).
 */
export const EMAIL_RELAY_ENV = {
  CP_EMAIL_SES: z.enum(["aws", "fake"]).optional(),
  SES_REGION: z
    .string()
    .regex(/^[a-z]{2}-[a-z]+-\d$/, "must be an AWS region")
    .optional(),
  SES_ACCOUNT_ID: z
    .string()
    .regex(/^\d{12}$/, "must be a 12-digit AWS account id")
    .optional(),
  SES_ACCESS_KEY_ID: z
    .string()
    .regex(/^[A-Z0-9]{16,128}$/, "must be an AWS access key id")
    .optional(),
  SES_SECRET_ACCESS_KEY: z.string().min(16).max(256).optional(),
  // The two configuration sets every tenant shares; their names when not these
  SES_CONFIGURATION_SET_TRANSACTIONAL: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/)
    .optional(),
  SES_CONFIGURATION_SET_MARKETING: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/)
    .optional(),
  // The SNS topics SES's events arrive from (comma-separated ARNs); any other is refused
  SES_EVENTS_TOPIC_ARNS: z
    .string()
    .regex(
      /^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]+(,arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]+)*$/
    )
    .optional(),
  // A shop's e-mails a day through the relay (M2 replaces it with the plan's allowance)
  CP_EMAIL_DAILY_CAP: z.coerce.number().int().min(1).max(1_000_000).optional(),
}

type RelayEnv = { [K in keyof typeof EMAIL_RELAY_ENV]?: string | number | undefined } & {
  NODE_ENV?: string | undefined
}

const AWS_REQUIRED = [
  "SES_REGION",
  "SES_ACCOUNT_ID",
  "SES_ACCESS_KEY_ID",
  "SES_SECRET_ACCESS_KEY",
  "SES_EVENTS_TOPIC_ARNS",
] as const

/** The cross-variable rules, added to the control plane's schema; messages name variables only. */
export function checkEmailRelayEnv(env: RelayEnv, issue: (path: string, message: string) => void) {
  if (env.CP_EMAIL_SES === "fake" && !isLocalEnv({ NODE_ENV: env.NODE_ENV })) {
    issue("CP_EMAIL_SES", "fake is allowed on development and test only")
  }
  if (env.CP_EMAIL_SES === "aws") {
    for (const name of AWS_REQUIRED) {
      if (env[name] === undefined) {
        issue(name, "is required with CP_EMAIL_SES=aws")
      }
    }
  }
}

export const DEFAULT_DAILY_CAP = 5000

export interface EmailRelaySetup {
  ses: SesApi
  account: SesAccount
  topicArns: readonly string[]
  dailyCap: number
}

let cached: { key: string; setup: EmailRelaySetup | null } | undefined
let fake: FakeSes | undefined

/** The process's fake SES (`CP_EMAIL_SES=fake`): the tests read what it sent. */
export function fakeSes(): FakeSes {
  fake ??= createFakeSes()
  return fake
}

/** Tests only: a new fake and a new reading of the environment. */
export function resetEmailRelaySetup(): void {
  cached = undefined
  fake = undefined
}

const value = (env: NodeJS.ProcessEnv, name: string): string | undefined => {
  const raw = env[name]?.trim()
  return raw === undefined || raw === "" ? undefined : raw
}

/** The relay's SES and account, or null when e-mail sending is off here. */
export function emailRelaySetup(env: NodeJS.ProcessEnv = process.env): EmailRelaySetup | null {
  const names = [
    "CP_EMAIL_SES",
    ...AWS_REQUIRED,
    "SES_CONFIGURATION_SET_TRANSACTIONAL",
    "SES_CONFIGURATION_SET_MARKETING",
    "CP_EMAIL_DAILY_CAP",
  ]
  // A digest, so the secret key is not kept a second time in the clear
  const key = createHash("sha256")
    .update(JSON.stringify(names.map((name) => value(env, name) ?? null)))
    .digest("hex")
  if (cached?.key === key) {
    return cached.setup
  }
  const mode = value(env, "CP_EMAIL_SES")
  const configurationSets: Record<EmailStream, string> = {
    transactional: value(env, "SES_CONFIGURATION_SET_TRANSACTIONAL") ?? "transactional",
    marketing: value(env, "SES_CONFIGURATION_SET_MARKETING") ?? "marketing",
  }
  const cap = Number(value(env, "CP_EMAIL_DAILY_CAP") ?? DEFAULT_DAILY_CAP)
  const topicArns = (value(env, "SES_EVENTS_TOPIC_ARNS") ?? "").split(",").filter(Boolean)
  let setup: EmailRelaySetup | null = null
  if (mode === "fake") {
    setup = {
      ses: fakeSes(),
      account: { region: "eu-central-1", accountId: "000000000000", configurationSets },
      topicArns,
      dailyCap: cap,
    }
  } else if (mode === "aws") {
    const region = value(env, "SES_REGION") ?? "eu-central-1"
    setup = {
      ses: createSesClient({
        region,
        accessKeyId: value(env, "SES_ACCESS_KEY_ID") ?? "",
        secretAccessKey: value(env, "SES_SECRET_ACCESS_KEY") ?? "",
      }),
      account: { region, accountId: value(env, "SES_ACCOUNT_ID") ?? "", configurationSets },
      topicArns,
      dailyCap: cap,
    }
  }
  cached = { key, setup }
  return setup
}
