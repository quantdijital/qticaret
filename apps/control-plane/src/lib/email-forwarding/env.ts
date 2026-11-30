import { z } from "@medusajs/framework/zod"
import { emailRelaySetup } from "../email-relay/env"
import type { EmailRelaySetup } from "../email-relay/env"
import { createInboundBucket, createFakeInboundBucket } from "./bucket"
import type { FakeInboundBucket, InboundBucket } from "./bucket"

/**
 * Forwarding's variables (docs/27 M6), part of the control plane's env
 * schema next to the relay's. Forwarding rides on the relay's SES
 * (`CP_EMAIL_SES`, its keys): off when the relay is off, and off with
 * `aws` until the receipt bucket and topic are set. `SES_INBOUND_BUCKET`:
 * the S3 bucket SES's receipt rule writes each message to (SSE-KMS, a
 * one-day lifecycle; the message is deleted once forwarded);
 * `SES_INBOUND_TOPIC_ARNS`: the SNS topics `/hooks/ses-inbound` accepts;
 * `SES_CONFIGURATION_SET_FORWARDING`: forwards' own configuration set
 * (default `forwarding`: kept apart from the shop's own mail);
 * `SES_FORWARDING_TENANT`: the platform's one SES tenant forwards go out
 * from (default `qt-forwarding`; review O5: a complaint about a forward
 * never counts against the shop's own tenant);
 * `CP_EMAIL_FORWARD_DAILY_CAP`: a shop's forwards a day (default 200).
 */
export const EMAIL_FORWARDING_ENV = {
  SES_INBOUND_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, "must be an S3 bucket name")
    .optional(),
  SES_INBOUND_TOPIC_ARNS: z
    .string()
    .regex(
      /^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]+(,arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]+)*$/
    )
    .optional(),
  SES_CONFIGURATION_SET_FORWARDING: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/)
    .optional(),
  CP_EMAIL_FORWARD_DAILY_CAP: z.coerce.number().int().min(1).max(100_000).optional(),
  // Not `qt-ten_…`: a shop's own tenant is never the forwarding one
  SES_FORWARDING_TENANT: z
    .string()
    .regex(/^(?!qt-ten_)[A-Za-z0-9_-]{1,64}$/)
    .optional(),
}

export const DEFAULT_FORWARD_DAILY_CAP = 200
/** docs/27 M6 O5: the platform's one SES tenant every forward goes out from. */
export const DEFAULT_FORWARDING_TENANT = "qt-forwarding"
/**
 * SES receives up to 40 MB; a forward larger than this is not sent on
 * (review D1: with `INBOUND_SLOTS` at once, the hook holds at most a few
 * such messages and their rewritten copy in memory).
 */
export const FORWARD_MAX_BYTES = 25 * 1024 * 1024

export interface ForwardingSetup {
  relay: EmailRelaySetup
  bucket: InboundBucket
  bucketName: string
  topicArns: readonly string[]
  configurationSet: string
  /** The SES tenant forwards and code e-mails go out from (never the shop's own). */
  tenantName: string
  dailyCap: number
}

let fakeBucket: FakeInboundBucket | undefined
let cached: { key: string; setup: ForwardingSetup | null } | undefined

/** The process's fake bucket (`CP_EMAIL_SES=fake`): the tests put messages in it. */
export function fakeInboundBucket(): FakeInboundBucket {
  fakeBucket ??= createFakeInboundBucket()
  return fakeBucket
}

/** Tests only. */
export function resetForwardingSetup(): void {
  fakeBucket = undefined
  cached = undefined
}

const value = (env: NodeJS.ProcessEnv, name: string): string | undefined => {
  const raw = env[name]?.trim()
  return raw === undefined || raw === "" ? undefined : raw
}

/** The daily cap alone (the view shows it even while receiving is not set up). */
export const forwardDailyCap = (env: NodeJS.ProcessEnv = process.env): number =>
  Number(value(env, "CP_EMAIL_FORWARD_DAILY_CAP") ?? DEFAULT_FORWARD_DAILY_CAP)

/**
 * The forwarding tenant's name alone: a teardown takes a shop's identity
 * off it even when receiving is not set up here (any more).
 */
export const forwardingTenantName = (env: NodeJS.ProcessEnv = process.env): string =>
  value(env, "SES_FORWARDING_TENANT") ?? DEFAULT_FORWARDING_TENANT

/** Forwarding's setup, or null when it is off here (no relay, or `aws` without bucket/topic). */
export function forwardingSetup(env: NodeJS.ProcessEnv = process.env): ForwardingSetup | null {
  const relay = emailRelaySetup(env)
  if (!relay) {
    return null
  }
  const mode = value(env, "CP_EMAIL_SES")
  const names = [
    "SES_INBOUND_BUCKET",
    "SES_INBOUND_TOPIC_ARNS",
    "SES_CONFIGURATION_SET_FORWARDING",
    "SES_FORWARDING_TENANT",
  ]
  const key = JSON.stringify([
    mode,
    relay.account.region,
    ...names.map((name) => value(env, name) ?? null),
  ])
  if (cached?.key === key) {
    return cached.setup ? { ...cached.setup, relay, dailyCap: forwardDailyCap(env) } : null
  }
  const bucketName =
    value(env, "SES_INBOUND_BUCKET") ?? (mode === "fake" ? "fake-inbound" : undefined)
  const topicArns = (value(env, "SES_INBOUND_TOPIC_ARNS") ?? "").split(",").filter(Boolean)
  let setup: ForwardingSetup | null = null
  if (bucketName && (mode === "fake" || topicArns.length > 0)) {
    setup = {
      relay,
      bucket:
        mode === "fake"
          ? fakeInboundBucket()
          : createInboundBucket({
              region: relay.account.region,
              accessKeyId: value(env, "SES_ACCESS_KEY_ID") ?? "",
              secretAccessKey: value(env, "SES_SECRET_ACCESS_KEY") ?? "",
            }),
      bucketName,
      topicArns,
      configurationSet: value(env, "SES_CONFIGURATION_SET_FORWARDING") ?? "forwarding",
      tenantName: forwardingTenantName(env),
      dailyCap: forwardDailyCap(env),
    }
  }
  cached = { key, setup }
  return setup
}
