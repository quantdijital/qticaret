import { DEFAULT_MESSAGE_LOCALE, messageLocaleOf } from "./locale"

/** The account messages a storefront request names the language of (docs/24 E). */
const CUSTOMER_ACCOUNT_TEMPLATES: ReadonlySet<string> = new Set([
  "account.password_reset",
  "account.verify_email",
])

/**
 * An account message's language for the loader: the one the request wrote
 * into the event's `metadata` (`http/reset-locale.ts`, server-written
 * `qt_locale`). Nothing for Turkish or for a staff member's message, whose
 * send stays as it was.
 */
export function accountMessageLocaleOf(
  template: string,
  metadata: Record<string, unknown> | null | undefined
): { locale?: string } {
  const locale = messageLocaleOf(metadata)
  return CUSTOMER_ACCOUNT_TEMPLATES.has(template) && locale !== DEFAULT_MESSAGE_LOCALE
    ? { locale }
    : {}
}
