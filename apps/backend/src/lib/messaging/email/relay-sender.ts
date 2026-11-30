import { signRequest } from "@qticaret/server-kit"
import { EMAIL_RELAY_PATHS, emailSenderViewSchema } from "@qticaret/types/control-plane"
import type { EmailSenderView } from "@qticaret/types/control-plane"
import { registerProcessCache } from "../../cache/process-caches"
import type { AiGatewayEndpoint } from "../../control-plane/ai-gateway"
import { readCapped } from "../../control-plane/read-capped"
import type { Fetch } from "../../control-plane/read-capped"
import { logger } from "../../logging"

/**
 * The shop's sending domain as the control plane's relay knows it (docs/27
 * M1): `GET /tenant-api/v1/email/sender`, signed as the pull is (Ek C9),
 * no redirect, ten seconds, the answer capped. With `EMAIL_TRANSPORT=relay`
 * the sender card shows these records and the From address is on this
 * domain, so the relay does not refuse it (`domain_not_allowed`).
 * Kept a few minutes; on a failure the last answer stands.
 */

export type RelaySender = NonNullable<EmailSenderView["sender"]>

const TIMEOUT_MS = 10_000
const ANSWER_MAX_BYTES = 16 * 1024
const FRESH_MS = 5 * 60 * 1000

export interface RelaySenderOptions {
  fetch?: Fetch | undefined
  now?: (() => number) | undefined
}

/** One read; undefined when the control plane cannot be read (null: no sender set up). */
export async function fetchRelaySender(
  endpoint: AiGatewayEndpoint,
  options: RelaySenderOptions = {}
): Promise<RelaySender | null | undefined> {
  const path = EMAIL_RELAY_PATHS.sender
  const headers = signRequest({
    method: "GET",
    path,
    tenantId: endpoint.tenantId,
    body: "",
    signer: endpoint.signer,
    now: (options.now ?? Date.now)(),
  })
  let response: Response
  try {
    response = await (options.fetch ?? fetch)(`${endpoint.url}${path}`, {
      method: "GET",
      headers: { ...headers, accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    logger.warn({ event: "messaging.relay_sender_unreachable" })
    return undefined
  }
  const text = await readCapped(response, ANSWER_MAX_BYTES).catch(() => null)
  if (response.status !== 200 || text === null) {
    logger.warn({ event: "messaging.relay_sender_refused", status: response.status })
    return undefined
  }
  let body: unknown = null
  try {
    body = JSON.parse(text)
  } catch {
    // read as a shape error below
  }
  const parsed = emailSenderViewSchema.safeParse(body)
  if (!parsed.success) {
    logger.warn({ event: "messaging.relay_sender_refused", status: 200, reason: "shape" })
    return undefined
  }
  return parsed.data.sender
}

let cached: { key: string; at: number; sender: RelaySender | null } | undefined
registerProcessCache(() => {
  cached = undefined
})

/**
 * The relay's sender for this shop, read at most every five minutes;
 * `fresh` reads it now ("Doğrula"). Undefined only when it was never read.
 */
export async function relaySender(
  endpoint: AiGatewayEndpoint,
  options: RelaySenderOptions & { fresh?: boolean } = {}
): Promise<RelaySender | null | undefined> {
  const key = `${endpoint.url}|${endpoint.tenantId}`
  const now = (options.now ?? Date.now)()
  if (cached?.key === key && !options.fresh && now - cached.at < FRESH_MS) {
    return cached.sender
  }
  const read = await fetchRelaySender(endpoint, options)
  if (read === undefined) {
    return cached?.key === key ? cached.sender : undefined
  }
  cached = { key, at: now, sender: read }
  return read
}

/** Whether the relay takes mail from this sender now (paused: it is kept and retried). */
export const relaySenderUsable = (sender: RelaySender | null | undefined): sender is RelaySender =>
  sender?.status === "verified" || sender?.status === "paused"

const LOCAL_PART = /^[A-Za-z0-9._%+-]{1,64}$/

/** The address's local part (`bildirim` from `bildirim@x.com`), when it is a plain one. */
export function localPartOf(address: string | null | undefined): string | null {
  const at = address?.lastIndexOf("@") ?? -1
  const local = at > 0 ? (address ?? "").slice(0, at) : ""
  return LOCAL_PART.test(local) ? local : null
}
