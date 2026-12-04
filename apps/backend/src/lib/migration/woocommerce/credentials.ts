import { isLocalEnv, parseEnv } from "../../env"
import type { Env } from "../../env"
import { isHttpsUrl } from "../../security/https-url"

/**
 * The shop's old WooCommerce site, as the owner connects it to move here
 * (adr/0042): its address and a REST API key with read permission
 * (WooCommerce > Settings > Advanced > REST API). Only reads, never writes.
 */

export const WOOCOMMERCE_PROVIDER = "woocommerce"

export interface WooCommerceCredentials {
  /** `https://host` or `https://host/sub/path`: never a query, a port or credentials. */
  siteUrl: string
  consumerKey: string
  consumerSecret: string
}

// What WooCommerce makes: `ck_`/`cs_` and a SHA-1 in hex; a little room for plugins' variants
export const CONSUMER_KEY = /^ck_[A-Za-z0-9]{20,64}$/
export const CONSUMER_SECRET = /^cs_[A-Za-z0-9]{20,64}$/

// A WordPress install's own path below the host (`/shop`): plain segments only
const SUB_PATH = /^(\/[A-Za-z0-9._~-]{1,100}){0,5}$/
// What the owner may paste after the site's own address: WordPress's admin or REST paths
const WORDPRESS_TAIL = /\/(wp-admin|wp-json|wp-login\.php|index\.php)(\/.*)?$/i

/**
 * The site's address as stored: https only, the default port, no
 * credentials; the query, the fragment, a trailing slash and a pasted
 * `/wp-admin…` or `/wp-json…` tail dropped. Null for anything else.
 * Whether the host is public is the transport's question, asked at every
 * request (`safeTransport`): a name can point elsewhere tomorrow.
 */
export function wooCommerceSiteUrl(value: string): string | null {
  const trimmed = value.trim()
  if (!isHttpsUrl(trimmed)) {
    return null
  }
  const url = new URL(trimmed)
  if (url.port !== "" || url.hostname === "") {
    return null
  }
  const path = url.pathname.replace(WORDPRESS_TAIL, "").replace(/\/+$/, "")
  if (!SUB_PATH.test(path) || path.split("/").some((part) => part === "." || part === "..")) {
    return null
  }
  return `${url.origin}${path}`
}

/** The account as `integration-credentials` keeps it; null when a part is missing or bent. */
export function wooCommerceCredentialsOf(account: {
  settings: Record<string, unknown>
  secrets: Record<string, string>
}): WooCommerceCredentials | null {
  const siteUrl = account.settings["site_url"]
  const consumerKey = account.secrets["consumer_key"]
  const consumerSecret = account.secrets["consumer_secret"]
  return typeof siteUrl === "string" &&
    wooCommerceSiteUrl(siteUrl) === siteUrl &&
    consumerKey !== undefined &&
    CONSUMER_KEY.test(consumerKey) &&
    consumerSecret !== undefined &&
    CONSUMER_SECRET.test(consumerSecret)
    ? { siteUrl, consumerKey, consumerSecret }
    : null
}

/**
 * A fake WooCommerce's origin on a developer's machine or in a test
 * (`WOOCOMMERCE_BASE_URL`); never outside an explicit development or test
 * environment, whatever is set.
 */
export const wooCommerceFakeOrigin = (
  env: Pick<Env, "WOOCOMMERCE_BASE_URL" | "NODE_ENV"> = parseEnv()
): string | undefined =>
  isLocalEnv(env) && env.WOOCOMMERCE_BASE_URL !== undefined
    ? env.WOOCOMMERCE_BASE_URL.replace(/\/+$/, "")
    : undefined
