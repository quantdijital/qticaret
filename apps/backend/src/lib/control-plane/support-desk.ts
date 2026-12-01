import { signRequest } from "@qticaret/server-kit"
import {
  SUPPORT_DESK_MAX_BYTES,
  SUPPORT_DESK_PATHS,
  SUPPORT_DESK_REFUSALS,
  SUPPORT_LIST_ANSWER_MAX_BYTES,
  SUPPORT_THREAD_ANSWER_MAX_BYTES,
  supportCreateRequestSchema,
  supportListResponseReadSchema,
  supportOneResponseReadSchema,
  supportPostMessageSchema,
  supportReadSchema,
  supportStatusSchema,
  supportThreadResponseReadSchema,
} from "@qticaret/types/control-plane"
import type {
  SupportCreateRequest,
  SupportDeskRefusal,
  SupportListResponse,
  SupportOneResponse,
  SupportPostMessage,
  SupportStatus,
  SupportThreadResponse,
} from "@qticaret/types/control-plane"
import type { z } from "zod"
import { errorSummary, logger } from "../logging"
import { aiGatewayEndpoint } from "./ai-gateway"
import type { AiGatewayEndpoint } from "./ai-gateway"
import { readCapped } from "./read-capped"
import type { Fetch } from "./read-capped"

/**
 * The shop's support requests on the control plane (adr/0061 Ek "Destek
 * talepleri"): signed as the pull is (Ek C9), plain `fetch`, no redirect,
 * ten seconds, the answer's bytes capped and read open (a field a newer
 * control plane adds is dropped), never sent twice (a signed request's
 * nonce is single use). The shop is the signature's: no body names it.
 * An unmanaged shop has none of this (`unmanaged`); the control plane
 * unreachable, refusing for another reason, or an older one without these
 * routes (404 on the path itself) is `unavailable`, by a code of ours.
 */

const TIMEOUT_MS = 10_000

export type SupportDeskResult<T> =
  | { kind: "ok"; value: T }
  | { kind: "unmanaged" }
  | { kind: "refused"; key: SupportDeskRefusal }
  | { kind: "unavailable"; code: string }

export interface SupportDeskOptions {
  /** Tests only: where and how to sign; the shop's configuration otherwise. */
  endpoint?: AiGatewayEndpoint | null | undefined
  fetch?: Fetch | undefined
  now?: (() => number) | undefined
}

const REFUSALS: ReadonlySet<string> = new Set(SUPPORT_DESK_REFUSALS)

function refusalOf(text: string): SupportDeskRefusal | null {
  try {
    const message = (JSON.parse(text) as { message?: unknown } | null)?.message
    return typeof message === "string" && REFUSALS.has(message)
      ? (message as SupportDeskRefusal)
      : null
  } catch {
    return null
  }
}

/** A signed request as sent: its body as signed (text or bytes), and how it is typed. */
export interface SignedCall {
  method: "GET" | "POST"
  path: string
  body: string | Buffer
  contentType?: string | undefined
}

/**
 * The call signed and sent: the control plane's response, or why there is
 * none (`unmanaged`: no control plane; `unavailable`: out of reach).
 */
export async function signedFetch(
  request: SignedCall,
  options: SupportDeskOptions
): Promise<Response | { kind: "unmanaged" } | { kind: "unavailable"; code: string }> {
  const endpoint = options.endpoint === undefined ? aiGatewayEndpoint() : options.endpoint
  if (endpoint === null) {
    return { kind: "unmanaged" }
  }
  const signed = signRequest({
    method: request.method,
    path: request.path,
    tenantId: endpoint.tenantId,
    body: request.body,
    signer: endpoint.signer,
    now: (options.now ?? Date.now)(),
  })
  const post = request.method === "POST"
  try {
    return await (options.fetch ?? fetch)(`${endpoint.url}${request.path}`, {
      method: request.method,
      headers: {
        ...signed,
        accept: "application/json",
        ...(post ? { "content-type": request.contentType ?? "application/json" } : {}),
      },
      // Bytes as their own copy: fetch's types take no Node Buffer
      ...(post
        ? { body: typeof request.body === "string" ? request.body : Uint8Array.from(request.body) }
        : {}),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (error) {
    logger.warn({ event: "support_desk.unreachable", err: errorSummary(error) })
    return { kind: "unavailable", code: "unreachable" }
  }
}

/** A refusal's key from the control plane's 4xx answer, when it is one the panel words. */
export function refusalIn(status: number, text: string): SupportDeskRefusal | null {
  return status >= 400 && status < 500 ? refusalOf(text) : null
}

export async function call<T>(
  request: SignedCall & { maxBytes: number },
  schema: z.ZodType<T>,
  options: SupportDeskOptions
): Promise<SupportDeskResult<T>> {
  const response = await signedFetch(request, options)
  if ("kind" in response) {
    return response
  }
  const text = await readCapped(response, request.maxBytes).catch(() => null)
  if (text === null) {
    logger.warn({ event: "support_desk.refused", status: response.status, reason: "size" })
    return { kind: "unavailable", code: "answer_too_large" }
  }
  const key = refusalIn(response.status, text)
  if (key !== null) {
    return { kind: "refused", key }
  }
  if (response.status !== 200 && response.status !== 201) {
    logger.warn({ event: "support_desk.refused", status: response.status })
    return { kind: "unavailable", code: `http_${String(response.status)}` }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { kind: "unavailable", code: "answer_not_json" }
  }
  const answer = schema.safeParse(parsed)
  if (!answer.success) {
    logger.warn({ event: "support_desk.refused", status: response.status, reason: "shape" })
    return { kind: "unavailable", code: "answer_shape" }
  }
  return { kind: "ok", value: answer.data }
}

/** A body checked against the contract before it is signed; never sent when it fails. */
function bodyOf<T>(schema: z.ZodType<T>, value: T): string | null {
  const checked = schema.safeParse(value)
  if (!checked.success) {
    return null
  }
  const body = JSON.stringify(checked.data)
  return Buffer.byteLength(body) <= SUPPORT_DESK_MAX_BYTES ? body : null
}

const invalid = { kind: "refused", key: "support.invalid" } as const

const post = <I, O>(
  path: string,
  input: z.ZodType<I>,
  value: I,
  output: z.ZodType<O>,
  options: SupportDeskOptions
): Promise<SupportDeskResult<O>> => {
  const body = bodyOf(input, value)
  return body === null
    ? Promise.resolve(invalid)
    : call({ method: "POST", path, body, maxBytes: SUPPORT_LIST_ANSWER_MAX_BYTES }, output, options)
}

export const listSupportRequests = (
  options: SupportDeskOptions = {}
): Promise<SupportDeskResult<SupportListResponse>> =>
  call(
    {
      method: "GET",
      path: SUPPORT_DESK_PATHS.requests,
      body: "",
      maxBytes: SUPPORT_LIST_ANSWER_MAX_BYTES,
    },
    supportListResponseReadSchema,
    options
  )

export const readSupportThread = (
  requestId: string,
  options: SupportDeskOptions = {}
): Promise<SupportDeskResult<SupportThreadResponse>> => {
  if (!/^[A-Za-z0-9_]{1,64}$/.test(requestId)) {
    return Promise.resolve(invalid)
  }
  return call(
    {
      method: "GET",
      path: `${SUPPORT_DESK_PATHS.thread}?id=${requestId}`,
      body: "",
      maxBytes: SUPPORT_THREAD_ANSWER_MAX_BYTES,
    },
    supportThreadResponseReadSchema,
    options
  )
}

export const openSupportRequest = (
  input: SupportCreateRequest,
  options: SupportDeskOptions = {}
): Promise<SupportDeskResult<SupportOneResponse>> =>
  post(
    SUPPORT_DESK_PATHS.requests,
    supportCreateRequestSchema,
    input,
    supportOneResponseReadSchema,
    options
  )

export const postSupportMessage = (
  input: SupportPostMessage,
  options: SupportDeskOptions = {}
): Promise<SupportDeskResult<SupportOneResponse>> =>
  post(
    SUPPORT_DESK_PATHS.messages,
    supportPostMessageSchema,
    input,
    supportOneResponseReadSchema,
    options
  )

export const markSupportRead = (
  requestId: string,
  options: SupportDeskOptions = {}
): Promise<SupportDeskResult<SupportOneResponse>> =>
  post(
    SUPPORT_DESK_PATHS.read,
    supportReadSchema,
    { request_id: requestId },
    supportOneResponseReadSchema,
    options
  )

export const setSupportStatus = (
  input: SupportStatus,
  options: SupportDeskOptions = {}
): Promise<SupportDeskResult<SupportOneResponse>> =>
  post(SUPPORT_DESK_PATHS.status, supportStatusSchema, input, supportOneResponseReadSchema, options)
