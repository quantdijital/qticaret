import { signRequest } from "@qticaret/server-kit"
import { EMAIL_CREDITS_PATHS, emailCreditsStatusReadSchema } from "@qticaret/types/control-plane"
import type { EmailCreditsStatus } from "@qticaret/types/control-plane"
import { registerProcessCache } from "../cache/process-caches"
import { errorSummary, logger } from "../logging"
import { aiGatewayEndpoint } from "./ai-gateway"
import type { AiGatewayEndpoint } from "./ai-gateway"
import { requestAiCreditOrder } from "./ai-credit-order"
import type { AiCreditOrderResult } from "./ai-credit-order"
import { readCapped } from "./read-capped"
import type { Fetch } from "./read-capped"

/**
 * The shop's marketing e-mail credits as the control plane says (docs/27
 * M2): `GET /tenant-api/v1/email/credits`, signed as the pull is, read
 * open (a field a newer control plane adds is dropped), kept 60 seconds
 * in this process (a failure 20 seconds, as null). Null: unmanaged,
 * unconfigured, unreachable or of another shape; the panel then shows no
 * credits, and nothing here stops a send (the relay decides).
 */

export const EMAIL_CREDITS_CACHE_MS = 60_000
const FAILURE_CACHE_MS = 20_000
const STATUS_TIMEOUT_MS = 5_000
// A status with ten packs and a pending order: far below this
const STATUS_MAX_BYTES = 16 * 1024

let kept: { at: number; status: EmailCreditsStatus | null } | null = null
registerProcessCache(() => {
  kept = null
})

export interface EmailCreditsOptions {
  /** Tests only: where and how to sign; the shop's configuration otherwise. */
  endpoint?: AiGatewayEndpoint | null | undefined
  fetch?: Fetch | undefined
  now?: (() => number) | undefined
  /** Ask now, whatever is kept (a campaign's turn, the scheduling check). */
  fresh?: boolean | undefined
}

async function ask(
  endpoint: AiGatewayEndpoint,
  options: EmailCreditsOptions,
  at: number
): Promise<EmailCreditsStatus | null> {
  const path = EMAIL_CREDITS_PATHS.credits
  const headers = signRequest({
    method: "GET",
    path,
    tenantId: endpoint.tenantId,
    body: "",
    signer: endpoint.signer,
    now: at,
  })
  let response: Response
  try {
    response = await (options.fetch ?? fetch)(`${endpoint.url}${path}`, {
      method: "GET",
      headers: { ...headers, accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
    })
  } catch (error) {
    logger.warn({ event: "email_credits.status_unreachable", err: errorSummary(error) })
    return null
  }
  const text = await readCapped(response, STATUS_MAX_BYTES).catch(() => null)
  if (response.status !== 200 || text === null) {
    logger.warn({ event: "email_credits.status_refused", status: response.status })
    return null
  }
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return null
  }
  const parsed = emailCreditsStatusReadSchema.safeParse(body)
  if (!parsed.success) {
    logger.warn({ event: "email_credits.status_refused", status: 200, reason: "shape" })
    return null
  }
  return parsed.data
}

export async function emailCreditsStatus(
  options: EmailCreditsOptions = {}
): Promise<EmailCreditsStatus | null> {
  const endpoint = options.endpoint === undefined ? aiGatewayEndpoint() : options.endpoint
  if (endpoint === null) {
    return null
  }
  const at = (options.now ?? Date.now)()
  if (kept !== null && options.fresh !== true) {
    const age = at - kept.at
    const ttl = kept.status === null ? FAILURE_CACHE_MS : EMAIL_CREDITS_CACHE_MS
    if (age >= 0 && age < ttl) {
      return kept.status
    }
  }
  const status = await ask(endpoint, options, at)
  kept = { at, status }
  return status
}

/** Forgets the kept status (a request just opened): the next read asks again. */
export function forgetEmailCreditsStatus(): void {
  kept = null
}

/** A top-up request for an e-mail pack, on the AI request's way (its answers too). */
export async function requestEmailCreditOrder(input: {
  packId: string
  requestedBy: string
}): Promise<AiCreditOrderResult> {
  const result = await requestAiCreditOrder(input, { path: EMAIL_CREDITS_PATHS.orders })
  forgetEmailCreditsStatus()
  return result
}
