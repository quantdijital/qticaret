import { createHash } from "node:crypto"

/**
 * The shop's N11 account (adr/0092 §6): its own app key and app secret
 * (n11 Satıcı Paneli > Hesabım > API Hesapları), both sealed by
 * `integration-credentials`. N11 has no seller number on its calls: the
 * key is the account. No test environment either (developer.n11.com does
 * not mention one), so there is no test mode.
 */

export interface N11Credentials {
  appKey: string
  appSecret: string
}

export interface N11AccountSource {
  settings: Record<string, unknown>
  secrets: Record<string, string>
}

/** The account as the panel stored it; null when a part is missing. */
export function n11CredentialsOf(account: N11AccountSource | null): N11Credentials | null {
  const appKey = account?.secrets["app_key"]
  const appSecret = account?.secrets["app_secret"]
  if (!appKey || !appSecret) {
    return null
  }
  return { appKey, appSecret }
}

/**
 * The account's name in the rate buckets' keys (Redis): a hash of the key,
 * never the key itself.
 */
export const n11AccountRef = (credentials: Pick<N11Credentials, "appKey">): string =>
  createHash("sha256").update(credentials.appKey).digest("hex").slice(0, 16)

/**
 * The headers that carry the key and secret on every REST call.
 *
 * UNCERTAIN (docs/entegrasyonlar/pazaryeri-standardi.md §1): developer.n11.com
 * says "appKey and appSecret in the header" without writing the header
 * names; a third-party guide writes `appkey`/`appsecret`. HTTP header names
 * are case-insensitive, so `appKey` and `appkey` are the same header; only
 * another spelling (`app-key`) would differ. Kept as a client option
 * (`N11ApiOptions.authHeaders`) to be confirmed on a real account (F16).
 * The category reads take both since 2025-08-15 (changelog), as every call here does.
 */
export const N11_AUTH_HEADERS: Readonly<{ key: string; secret: string }> = Object.freeze({
  key: "appkey",
  secret: "appsecret",
})
