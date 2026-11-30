import { signRequest } from "@qticaret/server-kit"
import {
  EMAIL_FORWARDING_MAX_BYTES,
  EMAIL_FORWARDING_PATHS,
  EMAIL_FORWARDING_REFUSALS,
  emailForwardingActionSchema,
  emailForwardingViewSchema,
} from "@qticaret/types/control-plane"
import type {
  EmailForwardingAction,
  EmailForwardingRefusal,
  EmailForwardingView,
} from "@qticaret/types/control-plane"
import { errorSummary, logger } from "../logging"
import { aiGatewayEndpoint } from "./ai-gateway"
import type { AiGatewayEndpoint } from "./ai-gateway"
import { readCapped } from "./read-capped"
import type { Fetch } from "./read-capped"

/**
 * The shop's free e-mail forwarding, kept by the control plane (docs/27
 * M6): `GET|POST /tenant-api/v1/email/forwarding`, signed as the pull is
 * (Ek C9), no redirect, ten seconds, the answer's bytes capped. A change
 * answers the new view or the control plane's refusal by key; anything
 * else (unconfigured, unreachable, another shape) is `unavailable`. The
 * target addresses come back masked; the full address goes one way only.
 */

const TIMEOUT_MS = 10_000
// Five targets and twenty routes: far below this
const ANSWER_MAX_BYTES = 32 * 1024

export type EmailForwardingResult =
  | { kind: "view"; view: EmailForwardingView }
  | { kind: "refused"; reason: EmailForwardingRefusal }
  | { kind: "unavailable" }

export interface EmailForwardingOptions {
  /** Tests only: where and how to sign; the shop's configuration otherwise. */
  endpoint?: AiGatewayEndpoint | null | undefined
  fetch?: Fetch | undefined
  now?: (() => number) | undefined
}

const REFUSAL_BY_MESSAGE = new Map(
  Object.entries(EMAIL_FORWARDING_REFUSALS).map(([key, value]) => [
    value.message as string,
    key as EmailForwardingRefusal,
  ])
)

function answerOf(status: number, text: string): EmailForwardingResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { kind: "unavailable" }
  }
  if (status === 200) {
    const view = emailForwardingViewSchema.safeParse(parsed)
    return view.success ? { kind: "view", view: view.data } : { kind: "unavailable" }
  }
  const message = (parsed as { message?: unknown } | null)?.message
  const reason = typeof message === "string" ? REFUSAL_BY_MESSAGE.get(message) : undefined
  return reason && reason !== "unavailable" ? { kind: "refused", reason } : { kind: "unavailable" }
}

async function call(
  method: "GET" | "POST",
  body: string,
  options: EmailForwardingOptions
): Promise<EmailForwardingResult> {
  const endpoint = options.endpoint === undefined ? aiGatewayEndpoint() : options.endpoint
  if (endpoint === null) {
    return { kind: "unavailable" }
  }
  const path = EMAIL_FORWARDING_PATHS.forwarding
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
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (error) {
    logger.warn({ event: "email_forwarding.unreachable", err: errorSummary(error) })
    return { kind: "unavailable" }
  }
  const text = await readCapped(response, ANSWER_MAX_BYTES).catch(() => null)
  const result = text === null ? { kind: "unavailable" as const } : answerOf(response.status, text)
  if (result.kind === "unavailable") {
    logger.warn({ event: "email_forwarding.refused", status: response.status })
  }
  return result
}

/** The shop's forwarding view (null `forwarding`: not offered here yet). */
export function emailForwardingView(
  options: EmailForwardingOptions = {}
): Promise<EmailForwardingResult> {
  return call("GET", "", options)
}

/** One change; answers the view after it. */
export function changeEmailForwarding(
  action: EmailForwardingAction,
  options: EmailForwardingOptions = {}
): Promise<EmailForwardingResult> {
  const parsed = emailForwardingActionSchema.safeParse(action)
  if (!parsed.success) {
    return Promise.resolve({ kind: "refused", reason: "invalid" })
  }
  const body = JSON.stringify(parsed.data)
  if (Buffer.byteLength(body) > EMAIL_FORWARDING_MAX_BYTES) {
    return Promise.resolve({ kind: "refused", reason: "invalid" })
  }
  return call("POST", body, options)
}
