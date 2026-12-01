/**
 * The shop's Trendyol account (adr/0092 §6): its own API key and secret,
 * sealed by `integration-credentials`, and its seller number, a setting.
 * The integrator's name in the User-Agent comes from the server's
 * environment (`TRENDYOL_INTEGRATOR_NAME`), `SelfIntegration` until the
 * platform is a registered integrator: switching needs no code change.
 */

export const SELF_INTEGRATION = "SelfIntegration"

/** What Trendyol takes as an integrator's name: letters, digits, spaces and `._-`. */
export const INTEGRATOR_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{1,59}$/

export interface TrendyolCredentials {
  sellerId: string
  apiKey: string
  apiSecret: string
  /** Trendyol's stage environment (its own keys, an allow-listed IP). */
  testMode: boolean
}

export interface TrendyolAccountSource {
  settings: Record<string, unknown>
  secrets: Record<string, string>
}

/** The account as the panel stored it; null when a part is missing. */
export function trendyolCredentialsOf(
  account: TrendyolAccountSource | null
): TrendyolCredentials | null {
  const sellerId = account?.settings["seller_id"]
  const apiKey = account?.secrets["api_key"]
  const apiSecret = account?.secrets["api_secret"]
  if (typeof sellerId !== "string" || !/^\d{1,15}$/.test(sellerId) || !apiKey || !apiSecret) {
    return null
  }
  return { sellerId, apiKey, apiSecret, testMode: account.settings["test_mode"] === true }
}

/** `<sellerId> - <integrator>`, as Trendyol requires on every call (else 403). */
export function trendyolUserAgent(sellerId: string, integrator: string = SELF_INTEGRATION): string {
  const name = INTEGRATOR_NAME.test(integrator) ? integrator : SELF_INTEGRATION
  return `${sellerId} - ${name}`
}

/** Basic auth of the key and secret; never logged (the logger masks `authorization`). */
export const basicAuth = (credentials: Pick<TrendyolCredentials, "apiKey" | "apiSecret">): string =>
  `Basic ${Buffer.from(`${credentials.apiKey}:${credentials.apiSecret}`).toString("base64")}`
