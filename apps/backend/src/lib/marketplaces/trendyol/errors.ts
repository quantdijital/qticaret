import { isProviderError } from "../../errors"

/**
 * What a failed Trendyol call means for its caller, read from the shared
 * client's `ProviderError` (`lib/clients`): the jobs decide on this, never
 * on Trendyol's text.
 * - `auth`: the key or secret is refused (401); ask the shop again.
 * - `forbidden`: refused for this seller or without the User-Agent (403).
 * - `not_found`: no such resource (404).
 * - `rate_limited`: our bucket or Trendyol's 429; try later.
 * - `unavailable`: the network, a timeout, a 5xx or an open circuit; try later.
 * - `rejected`: Trendyol refused the request itself (a 4xx with its own
 *   code, `error_<key>`); not retried, shown to staff.
 * - `invalid_response`: an answer not as documented.
 */
export type TrendyolFailure =
  | "auth"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "unavailable"
  | "rejected"
  | "invalid_response"
  | "unknown"

const UNAVAILABLE_CODES = new Set([
  "network_error",
  "timeout",
  "circuit_open",
  "outcome_unknown",
  "aborted",
])

export function trendyolFailureOf(error: unknown): TrendyolFailure {
  if (!isProviderError(error)) {
    return "unknown"
  }
  const code = error.providerCode
  switch (code) {
    case "http_401":
      return "auth"
    case "http_403":
      return "forbidden"
    case "http_404":
      return "not_found"
    case "http_429":
    case "rate_limited":
      return "rate_limited"
    case "invalid_response":
      return "invalid_response"
  }
  if (UNAVAILABLE_CODES.has(code) || /^http_5\d\d$/.test(code)) {
    return "unavailable"
  }
  if (code.startsWith("error_") || /^http_4\d\d$/.test(code)) {
    return "rejected"
  }
  return "unknown"
}

/** Whether the call may succeed later unchanged: the job keeps it queued. */
export const isTransientTrendyolFailure = (error: unknown): boolean =>
  ["rate_limited", "unavailable"].includes(trendyolFailureOf(error))

/**
 * Trendyol's refusal body (`{ errors: [{ key, message }] }`): its key as
 * the code, its sentence for staff (made safe by `providerText`).
 */
export function trendyolFault(body: unknown): { code: string; text: string | null } | undefined {
  if (typeof body !== "object" || body === null) {
    return undefined
  }
  const errors = (body as { errors?: unknown }).errors
  const first: unknown = Array.isArray(errors) ? errors[0] : undefined
  if (typeof first !== "object" || first === null) {
    return undefined
  }
  const { key, message } = first as { key?: unknown; message?: unknown }
  if (typeof key !== "string" || key === "") {
    return undefined
  }
  return { code: key, text: typeof message === "string" ? message : null }
}
