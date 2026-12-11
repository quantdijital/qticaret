import { parseStaffAppOrigins } from "@qticaret/types/control-plane"
import { storefrontHostname } from "../../tenants/hostname"
import type { ShopDomains } from "../../tenants/hostname"
import type { RuntimeSecrets } from "../../vault/tenant-secrets"
import { ProvisioningError } from "../provisioner"
import type { ProvisionTarget } from "../provisioner"
import { databaseUrl, withoutLibpqEnv } from "../local/database-urls"
import { managedShopEnv } from "../shop-env"
import type { DockerShop } from "./names"
import { shopAccessKeyId, shopBuckets } from "./object-store"
import { shopRedisUrl } from "./redis-acl"

/**
 * A Docker shop's environment (F16.4). Three parts, put together each
 * time a container is made, never written down together:
 *
 * 1. its store (`writeRuntimeSecrets`): its secrets, its database URL
 *    (direct, without a query), its shared Redis URL (its own ACL user),
 *    its origins and its id; a 0600 file
 *    under the control plane's state folder (docker-provisioner.ts);
 * 2. the platform's shared settings for every shop (`CP_DOCKER_SHOP_ENV_FILE`,
 *    0600: the object store's endpoint, Turnstile, mail; never the shared
 *    Redis's URL nor an object-store key, each shop has its own user and key
 *    there, redis-acl.ts, object-store.ts):
 *    read at each start, so a rotated key reaches every shop at its next
 *    start. It may not set what the store or the provisioner sets;
 * 3. what the provisioner derives: the running shop's or a command's
 *    database URL (database-urls.ts's rules), the worker mode, and the
 *    control plane's own settings every shop is given (`platformShopEnv`:
 *    the staff app's origins).
 *
 * The values reach Docker through the CLI's own environment and `-e NAME`
 * (names only on its command line, docker-cli.ts): never argv or a label.
 * Docker keeps a container's environment in its config (`docker inspect`,
 * readable by whoever reaches the daemon, root-equivalent anyway); a daemon
 * in debug mode would log it, so the provisioner refuses to run on one
 * (review M1).
 */

export interface DockerShopSettings {
  /** The shared Postgres's `host:port`, from the admin URL. */
  pg_host: string
  /** false: the internal Postgres speaks no TLS (`sslmode=disable` on every URL). */
  pg_tls: boolean
  control_plane_url: string
  /** The platform's domain: the shop's panel is `https://<code>.<domain>` (adr/0091 addendum §1). */
  public_domain: string
  /** `STOREFRONT_DOMAIN`: the fallback storefronts' own domain; null while not chosen. */
  storefront_domain: string | null
  /** `CP_DOCKER_REDIS_ADMIN_URL`: the shared Redis's server; the shop gets its own user there. */
  redis_admin_url: string
}

const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/

/** Why `domain` cannot be the platform's domain, or null. */
export function publicDomainProblem(domain: string): string | null {
  return DOMAIN.test(domain) && domain.length <= 200 ? null : "must be a domain name"
}

/**
 * The shop's panel origin (adr/0091 §3.1, addendum 2026-12-02 §1):
 * `https://<code>.<platform>`, backend and panel on one origin.
 */
export function panelOrigin(shop: DockerShop, domain: string): string {
  // Checked here too: the support grant reaches this without a provisioner (review L2)
  if (publicDomainProblem(domain)) {
    throw new ProvisioningError("provisioning.docker_settings_invalid")
  }
  return `https://${shop.code}.${domain}`
}

/**
 * The shop's fallback storefront origin (addendum §1), the host the control
 * plane records as its `platform_subdomain` (tenants/hostname.ts):
 * `https://<code>.<storefront domain>`, or `https://<code>-vitrin.<platform>`
 * while no storefront domain is set. A bound own domain answers too (nginx,
 * 10-default); this name then 301s to it.
 */
export function storefrontOrigin(
  shop: DockerShop,
  domain: string,
  storefrontDomain: string | null
): string {
  const domains: ShopDomains = {
    platformDomain: domain,
    storefrontDomain: storefrontDomain ?? undefined,
  }
  if (
    publicDomainProblem(domain) ||
    (storefrontDomain !== null && publicDomainProblem(storefrontDomain))
  ) {
    throw new ProvisioningError("provisioning.docker_settings_invalid")
  }
  return `https://${storefrontHostname(shop.code, domains)}`
}

/**
 * The shop's own object-store settings (object-store.ts): its key, its
 * public bucket (files at `https://files.<domain>/<bucket>`) and its private
 * one. The endpoint and region stay the platform's (the shared settings).
 */
export function shopObjectStoreEnv(
  shop: DockerShop,
  domain: string,
  secret: string
): Record<string, string> {
  const buckets = shopBuckets(shop)
  return {
    S3_ACCESS_KEY_ID: shopAccessKeyId(shop),
    S3_SECRET_ACCESS_KEY: secret,
    S3_BUCKET: buckets.public,
    S3_FILE_URL: `https://files.${domain}/${buckets.public}`,
    S3_PRIVATE_BUCKET: buckets.private,
  }
}

/** The store's contents: written once, at the setup's secrets step. */
export function composeDockerStore(
  t: ProvisionTarget,
  shop: DockerShop,
  secrets: RuntimeSecrets["values"],
  settings: DockerShopSettings
): Record<string, string> {
  if (publicDomainProblem(settings.public_domain)) {
    throw new ProvisioningError("provisioning.docker_settings_invalid")
  }
  const panel = panelOrigin(shop, settings.public_domain)
  const storefront = storefrontOrigin(shop, settings.public_domain, settings.storefront_domain)
  return {
    NODE_ENV: "production",
    // The direct URL; the running shop's and a command's are derived from it (below)
    DATABASE_URL: databaseUrl(shop.database, secrets.DATABASE_PASSWORD, settings.pg_host),
    // Its own ACL user on the shared Redis (redis-acl.ts), never the platform's login
    REDIS_URL: shopRedisUrl(settings.redis_admin_url, shop, secrets.REDIS_PASSWORD),
    // Its own key and buckets on the object store (object-store.ts), never a shared key
    ...shopObjectStoreEnv(shop, settings.public_domain, secrets.OBJECT_STORE_SECRET),
    BACKEND_URL: panel,
    ADMIN_CORS: panel,
    AUTH_CORS: panel,
    STORE_CORS: storefront,
    STOREFRONT_ORIGIN: storefront,
    ...managedShopEnv(t, secrets, settings.control_plane_url),
    MEDUSA_DISABLE_TELEMETRY: "true",
  }
}

// The shared settings file names only these (review M2, L4: an allowlist, not a
// blocklist): the object store's endpoint and region, Turnstile, mail, the pool
// sizes, traces, the platform's VAPID pair and Firebase service account for
// staff push (adr/0094 §6, §9). Not
// REDIS_URL nor the object store's key and buckets: each shop's are its own,
// in its store (redis-acl.ts, object-store.ts)
const SHARED_NAMES =
  /^(?:S3_ENDPOINT|S3_REGION|TURNSTILE_[A-Z0-9_]+|TRUST_CF_CONNECTING_IP|EMAIL_[A-Z0-9_]+|RESEND_[A-Z0-9_]+|DATABASE_POOL_[A-Z_]+|OTEL_[A-Z0-9_]+|LOG_LEVEL|STAFF_PUSH_VAPID_(?:PUBLIC_KEY|PRIVATE_KEY|SUBJECT)|STAFF_PUSH_FCM_SERVICE_ACCOUNT)$/
// Never in a store either: what bends the docker CLI, the loader or Node and libpq
const STORE_RESERVED =
  /^(?:DOCKER_.*|BUILDKIT_.*|GO[A-Z0-9_]*|(?:HTTPS?|NO|ALL)_PROXY|PATH|HOME|TMPDIR|LD_.*|GCONV_PATH|SSL_CERT_.*|UV_.*|NODE_(?!ENV$).*|PORT|MEDUSA_WORKER_MODE)$/
const NAME = /^[A-Z][A-Z0-9_]*$/

/**
 * What the control plane gives every shop at each start, from its own
 * settings (not the store, written once at the setup, so a shop set up
 * before a setting existed gets it too). adr/0094 Ek 2026-12-11 §3: the
 * staff app's origins (`STAFF_APP_ORIGINS`, its two allowed values only),
 * which the shop's medusa-config adds to its admin and auth CORS beside
 * `ADMIN_CORS`/`AUTH_CORS` (those keep their http(s) rule and its own
 * panel origin). Null: the app's sign-in is off, nothing is given.
 */
export function platformShopEnv(staffAppOrigins: string | null): Record<string, string> {
  if (staffAppOrigins === null) {
    return {}
  }
  const origins = parseStaffAppOrigins(staffAppOrigins)
  if (!origins) {
    throw new ProvisioningError("provisioning.docker_settings_invalid")
  }
  return { STAFF_APP_ORIGINS: origins.join(",") }
}

// What `platformShopEnv` may set: nothing a store or the shared settings own
const PLATFORM_NAMES = /^STAFF_APP_ORIGINS$/

/**
 * The store and the shared settings as one env: refused when the settings
 * name a variable outside their list or one the store has (the name only
 * in the code, never the value); libpq's variables dropped from the store.
 * The control plane's own per-start values (`platformShopEnv`) last: never
 * named by the store or the settings.
 */
export function mergeShopEnv(
  store: Record<string, string>,
  shared: Record<string, string>,
  platform: Record<string, string> = {}
): Record<string, string> {
  for (const name of Object.keys(shared)) {
    if (!SHARED_NAMES.test(name) || name in store) {
      throw new ProvisioningError("provisioning.docker_shared_env_invalid")
    }
  }
  for (const name of Object.keys(store)) {
    if (!NAME.test(name) || STORE_RESERVED.test(name)) {
      throw new ProvisioningError("provisioning.env_value_invalid")
    }
  }
  for (const name of Object.keys(platform)) {
    if (!PLATFORM_NAMES.test(name) || name in store || name in shared) {
      throw new ProvisioningError("provisioning.env_value_invalid")
    }
  }
  return { ...shared, ...withoutLibpqEnv(store), ...platform }
}

/**
 * A URL on the shared Postgres as the shop's processes use it: the
 * stored one without its query, on the pooler's `host:port` when one is
 * given, with `sslmode=disable` when the internal server speaks no TLS
 * (Medusa opens TLS to any host but localhost, docs/08).
 */
export function dockerDatabaseUrl(stored: string, pooler: string | null, tls: boolean): string {
  let url: URL
  try {
    url = new URL(stored)
  } catch {
    throw new ProvisioningError("provisioning.secrets_missing")
  }
  url.search = ""
  url.hash = ""
  if (pooler) {
    url.host = pooler
  }
  if (!tls) {
    url.searchParams.set("sslmode", "disable")
  }
  return url.toString()
}
