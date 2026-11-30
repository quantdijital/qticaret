import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  DEFAULT_MESSAGE_LOCALE,
  ORDER_LOCALE_KEY,
  requestMessageLocaleOf,
} from "../../lib/messaging/locale"

type Metadata = Record<string, unknown>

const isRecord = (value: unknown): value is Metadata =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * `metadata` with the request's language as the server writes it (docs/24
 * E3): `qt_locale` for a language other than Turkish, never what the
 * client put under that key. Anything else in it is the client's, as
 * Medusa takes it; a `metadata` that is no object is left for Medusa's
 * check to refuse.
 */
export function metadataWithLocale(metadata: unknown, locale: string): unknown {
  if (metadata !== undefined && !isRecord(metadata)) {
    return metadata
  }
  const next: Metadata = { ...(metadata ?? {}) }
  Reflect.deleteProperty(next, ORDER_LOCALE_KEY)
  if (locale !== DEFAULT_MESSAGE_LOCALE) {
    next[ORDER_LOCALE_KEY] = locale
  }
  return next
}

/**
 * A customer's password reset request (`POST /auth/customer/emailpass/reset-password?locale=en`)
 * names the storefront's language; Medusa hands the body's `metadata` to
 * its `auth.password_reset` event (2.22.7), whose e-mail is then written in
 * that language. An unknown language is refused. Mounted without
 * `methods`, so it runs before Medusa's own body check.
 */
export function resetRequestLocale(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
): void {
  if (req.method !== "POST") {
    next()
    return
  }
  try {
    const locale = requestMessageLocaleOf(req.query["locale"])
    if (isRecord(req.body)) {
      req.body["metadata"] = metadataWithLocale(req.body["metadata"], locale)
    }
    next()
  } catch (error) {
    next(error)
  }
}

/**
 * The same for an e-mail verification code (`POST /auth/verification/request?locale=en`,
 * docs/24 E): Medusa keeps the body's `metadata` on the verification it
 * creates and hands it to `auth.verification_requested` (2.22.7). Medusa
 * keeps the first request's metadata when the same address asks again, so
 * a code asked again carries the language of the first ask.
 */
export const verificationRequestLocale = resetRequestLocale
