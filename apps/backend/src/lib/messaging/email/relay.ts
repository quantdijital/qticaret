import { createHash } from "node:crypto"
import { signRequest } from "@qticaret/server-kit"
import {
  EMAIL_RELAY_FINAL_REFUSALS,
  EMAIL_RELAY_MAX_BYTES,
  EMAIL_RELAY_PATHS,
  EMAIL_RELAY_REFUSALS,
  emailRelayRequestSchema,
  emailRelayResponseSchema,
} from "@qticaret/types/control-plane"
import type { EmailRelayRefusal, EmailRelayRequest } from "@qticaret/types/control-plane"
import type { AiGatewayEndpoint } from "../../control-plane/ai-gateway"
import { readCapped } from "../../control-plane/read-capped"
import type { Fetch } from "../../control-plane/read-capped"
import type { EmailTransport, OutgoingEmail } from "./transports"

/**
 * The control plane's e-mail relay as a transport (adr/0090 §3, docs/27
 * M1): `POST /tenant-api/v1/email/send`, signed as the pull is (Ek C9),
 * plain `fetch` to the control plane, no redirect, 15 seconds, the answer
 * capped. No AWS key is here: the control plane sends with SES. A refusal
 * throws a `RelayError` that says whether a retry can help (`final`) and
 * whether the recipient is suppressed; the outbox (`outbox.ts`) decides.
 * Neither the message nor an address is logged or put in an error.
 */

const SEND_TIMEOUT_MS = 15_000
const ANSWER_MAX_BYTES = 4 * 1024

export class RelayError extends Error {
  constructor(
    /** A refusal's key, or `unreachable`, `answer_*`, `request_invalid`. */
    readonly code: string,
    /** No retry will succeed: the outbox gives the message up. */
    readonly final: boolean
  ) {
    super(`email relay: ${code}`)
    this.name = "RelayError"
  }

  get suppressed(): boolean {
    return this.code === "suppressed"
  }
}

const KEY = /^[A-Za-z0-9_.:@-]{1,200}$/

/** The relay's key: ours as it is when it fits, else its digest (the same key, the same digest). */
export const relayKeyOf = (key: string): string =>
  KEY.test(key) ? key : `sha256:${createHash("sha256").update(key).digest("hex")}`

/** A template name as the relay tags it (`marketing.campaign` → `marketing_campaign`). */
export const relayTagOf = (template: string): string =>
  template.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64) || "message"

export function relayRequestOf(email: OutgoingEmail): EmailRelayRequest | null {
  const parsed = emailRelayRequestSchema.safeParse({
    idempotency_key: relayKeyOf(email.idempotencyKey),
    // Unnamed, it is marketing (security review DÜŞÜK-1): a credit, never a free pass
    stream: email.stream ?? "marketing",
    from: email.from,
    to: email.to,
    reply_to: email.replyTo,
    subject: email.subject,
    html: email.html,
    text: email.text,
    template: relayTagOf(email.template),
    list_unsubscribe: email.headers ?? null,
  })
  return parsed.success ? parsed.data : null
}

const refusalOf = (status: number, text: string): EmailRelayRefusal | null => {
  let message: unknown
  try {
    message = (JSON.parse(text) as { message?: unknown } | null)?.message
  } catch {
    return null
  }
  const entry = Object.entries(EMAIL_RELAY_REFUSALS).find(
    ([, refusal]) => refusal.status === status && refusal.message === message
  )
  return entry ? (entry[0] as EmailRelayRefusal) : null
}

export interface RelayTransportOptions {
  fetch?: Fetch | undefined
  now?: (() => number) | undefined
}

export function createRelayTransport(
  endpoint: AiGatewayEndpoint,
  options: RelayTransportOptions = {}
): EmailTransport {
  return {
    name: "relay",
    send: async (email, signal) => {
      const request = relayRequestOf(email)
      if (!request) {
        throw new RelayError("request_invalid", true)
      }
      const body = JSON.stringify(request)
      if (Buffer.byteLength(body) > EMAIL_RELAY_MAX_BYTES) {
        throw new RelayError("request_too_large", true)
      }
      const path = EMAIL_RELAY_PATHS.send
      const signed = signRequest({
        method: "POST",
        path,
        tenantId: endpoint.tenantId,
        body,
        signer: endpoint.signer,
        now: (options.now ?? Date.now)(),
      })
      const timeout = AbortSignal.timeout(SEND_TIMEOUT_MS)
      let response: Response
      try {
        response = await (options.fetch ?? fetch)(`${endpoint.url}${path}`, {
          method: "POST",
          headers: { ...signed, "content-type": "application/json", accept: "application/json" },
          body,
          redirect: "error",
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        })
      } catch {
        throw new RelayError("unreachable", false)
      }
      const text = await readCapped(response, ANSWER_MAX_BYTES).catch(() => null)
      if (text === null) {
        throw new RelayError("answer_too_large", false)
      }
      if (response.status === 200) {
        let parsed: unknown = null
        try {
          parsed = JSON.parse(text)
        } catch {
          // read as a shape error below
        }
        const answer = emailRelayResponseSchema.safeParse(parsed)
        if (!answer.success) {
          throw new RelayError("answer_shape", false)
        }
        return { id: answer.data.message_id }
      }
      const refusal = refusalOf(response.status, text)
      if (refusal) {
        throw new RelayError(refusal, EMAIL_RELAY_FINAL_REFUSALS.includes(refusal))
      }
      throw new RelayError(`http_${String(response.status)}`, false)
    },
  }
}
