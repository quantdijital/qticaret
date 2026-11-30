import { signRequest } from "@qticaret/server-kit"
import {
  MAILBOX_MAX_BYTES,
  MAILBOX_PATHS,
  MAILBOX_REFUSALS,
  mailboxActionSchema,
  mailboxChangeAnswerReadSchema,
  mailboxViewReadSchema,
} from "@qticaret/types/control-plane"
import type { MailboxAction, MailboxRefusal, MailboxView } from "@qticaret/types/control-plane"
import { z } from "zod"
import { errorSummary, logger } from "../logging"
import { aiGatewayEndpoint } from "./ai-gateway"
import type { AiGatewayEndpoint } from "./ai-gateway"
import { readCapped } from "./read-capped"
import type { Fetch } from "./read-capped"

/**
 * The shop's mailboxes on its own domain, kept by the control plane
 * (docs/27 M7): `GET|POST /tenant-api/v1/email/mailboxes`, signed as the
 * pull is (Ek C9), no redirect, 35 seconds (a change waits on the
 * mail server), the answer's bytes capped. A change answers the new view
 * and, when the platform made the password, that password once; or the
 * control plane's refusal by key. Anything else (unconfigured,
 * unreachable, another shape) is `unavailable`. Neither the password
 * sent nor the one answered is ever logged.
 */

// Review D4: the control plane makes up to two Mailcow calls of ten seconds each, then its view
export const MAILBOX_TIMEOUT_MS = 35_000
// A hundred mailboxes and a dozen DNS records: far below this
const ANSWER_MAX_BYTES = 64 * 1024

export type MailboxesResult =
  | { kind: "view"; view: MailboxView | null; passwordOnce: string | null }
  | { kind: "refused"; reason: MailboxRefusal }
  | { kind: "unavailable" }

export interface MailboxesOptions {
  /** Tests only: where and how to sign; the shop's configuration otherwise. */
  endpoint?: AiGatewayEndpoint | null | undefined
  fetch?: Fetch | undefined
  now?: (() => number) | undefined
}

const REFUSAL_BY_MESSAGE = new Map(
  Object.entries(MAILBOX_REFUSALS).map(([key, value]) => [
    value.message as string,
    key as MailboxRefusal,
  ])
)

const getAnswerSchema = z.object({ mailboxes: mailboxViewReadSchema.nullable() })

function answerOf(method: "GET" | "POST", status: number, text: string): MailboxesResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { kind: "unavailable" }
  }
  if (status === 200) {
    if (method === "GET") {
      const read = getAnswerSchema.safeParse(parsed)
      return read.success
        ? { kind: "view", view: read.data.mailboxes, passwordOnce: null }
        : { kind: "unavailable" }
    }
    const read = mailboxChangeAnswerReadSchema.safeParse(parsed)
    return read.success
      ? {
          kind: "view",
          view: read.data.view,
          passwordOnce: read.data.password_once,
        }
      : { kind: "unavailable" }
  }
  const message = (parsed as { message?: unknown } | null)?.message
  const reason = typeof message === "string" ? REFUSAL_BY_MESSAGE.get(message) : undefined
  return reason && reason !== "unavailable" ? { kind: "refused", reason } : { kind: "unavailable" }
}

async function call(
  method: "GET" | "POST",
  body: string,
  options: MailboxesOptions
): Promise<MailboxesResult> {
  const endpoint = options.endpoint === undefined ? aiGatewayEndpoint() : options.endpoint
  if (endpoint === null) {
    return { kind: "unavailable" }
  }
  const path = MAILBOX_PATHS.mailboxes
  const signed = signRequest({
    method,
    path,
    tenantId: endpoint.tenantId,
    body,
    signer: endpoint.signer,
    now: (options.now ?? Date.now)(),
  })
  let response: Response
  try {
    response = await (options.fetch ?? fetch)(`${endpoint.url}${path}`, {
      method,
      headers: {
        ...signed,
        accept: "application/json",
        ...(method === "POST" ? { "content-type": "application/json" } : {}),
      },
      ...(method === "POST" ? { body } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(MAILBOX_TIMEOUT_MS),
    })
  } catch (error) {
    logger.warn({ event: "mailbox.unreachable", err: errorSummary(error) })
    return { kind: "unavailable" }
  }
  const text = await readCapped(response, ANSWER_MAX_BYTES).catch(() => null)
  const result =
    text === null ? { kind: "unavailable" as const } : answerOf(method, response.status, text)
  if (result.kind === "unavailable") {
    logger.warn({ event: "mailbox.refused", status: response.status })
  }
  return result
}

/** The shop's mailboxes view (null `view`: not offered here yet). */
export function mailboxesView(options: MailboxesOptions = {}): Promise<MailboxesResult> {
  return call("GET", "", options)
}

/** One change; answers the view after it (and a password made by the platform, once). */
export function changeMailboxes(
  action: MailboxAction,
  options: MailboxesOptions = {}
): Promise<MailboxesResult> {
  const parsed = mailboxActionSchema.safeParse(action)
  if (!parsed.success) {
    const weak =
      (action.action === "create" || action.action === "reset_password") &&
      parsed.error.issues.some((issue) => issue.path[0] === "password")
    return Promise.resolve({ kind: "refused", reason: weak ? "weak_password" : "invalid" })
  }
  const body = JSON.stringify(parsed.data)
  if (Buffer.byteLength(body) > MAILBOX_MAX_BYTES) {
    return Promise.resolve({ kind: "refused", reason: "invalid" })
  }
  return call("POST", body, options)
}
