import { ProviderError } from "../../errors"
import { WOOCOMMERCE_PROVIDER } from "./credentials"
import type { Observed } from "./observed"

/**
 * WooCommerce's failures as i18n keys (`woocommerce.*`), never the site's
 * own words nor the shared client's cause. `retryable` marks the ones a
 * later run (or a resumed one) may get past.
 */

export type WooCommerceErrorCode =
  | "woocommerce.site_url_invalid"
  | "woocommerce.site_redirects"
  | "woocommerce.key_refused"
  | "woocommerce.key_cannot_read"
  | "woocommerce.not_found"
  | "woocommerce.request_refused"
  | "woocommerce.page_too_large"
  | "woocommerce.invalid_response"
  | "woocommerce.too_many_pages"
  | "woocommerce.site_busy"
  | "woocommerce.unreachable"
  | "woocommerce.run_budget_spent"
  | "woocommerce.wait_budget_spent"
  | "woocommerce.byte_budget_spent"

export const wooCommerceError = (code: WooCommerceErrorCode, retryable = false): ProviderError =>
  new ProviderError({ provider: WOOCOMMERCE_PROVIDER, providerCode: code, retryable })

// A redirect refused by `safeTransport` before its target is resolved or asked
const REDIRECT = "redirect_not_allowed"

const BY_CODE: Readonly<Record<string, WooCommerceErrorCode>> = {
  http_401: "woocommerce.key_refused",
  http_403: "woocommerce.key_cannot_read",
  http_404: "woocommerce.not_found",
  http_410: "woocommerce.not_found",
  response_too_large: "woocommerce.page_too_large",
  invalid_response: "woocommerce.invalid_response",
}

/**
 * The shared client's failure as WooCommerce's own key. An address the
 * transport would not reach (private, loopback, a port of its own) reads
 * as an unreachable site, alike with a name that does not resolve: the
 * answer must not tell which internal names exist (security review M1).
 */
export function translate(error: unknown, seen: Observed | undefined): unknown {
  if (!(error instanceof ProviderError) || error.provider !== WOOCOMMERCE_PROVIDER) {
    return error
  }
  const code = error.providerCode
  if (code === "url_not_allowed") {
    return seen?.refusal === REDIRECT
      ? wooCommerceError("woocommerce.site_redirects")
      : wooCommerceError("woocommerce.unreachable", true)
  }
  if (code === "aborted" || code.startsWith("woocommerce.")) {
    return error
  }
  const mapped = BY_CODE[code]
  if (mapped) {
    return wooCommerceError(mapped)
  }
  const status = /^http_(\d{3})$/.exec(code)?.[1]
  if (status?.startsWith("3")) {
    return wooCommerceError("woocommerce.site_redirects")
  }
  if (status?.startsWith("4") && status !== "429") {
    return wooCommerceError("woocommerce.request_refused")
  }
  return wooCommerceError("woocommerce.unreachable", true)
}
