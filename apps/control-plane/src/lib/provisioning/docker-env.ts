import { z } from "@medusajs/framework/zod"
import { DOCKER_LIMITS_ENV } from "./docker/limits"
import { imageRefProblem, networkNameProblem, zoneProblem } from "./docker/names"
import { s3AdminUrlProblem } from "./docker/object-store"

/**
 * The Docker provisioner's variables (F16.4, adr/0091 §2), part of the
 * control plane's env schema (lib/env.ts), read with `CP_PROVISIONER=docker`
 * only. Docker is allowed once deployed only (production, staging): a
 * developer's machine has the local provisioner and the tests the fake
 * one, the shops' internal names resolve on the platform network only,
 * and a developer's control plane never makes containers by surprise.
 *
 * `CP_DOCKER_PG_ADMIN_URL`: the shared Postgres server's administrative
 * login, used to make and drop `qt_tenant_<…>` and its role, nothing else.
 * Straight to Postgres, never through PgBouncer (DDL, adr/0091 §7.2). A
 * name on the platform's internal network only (a Docker service,
 * `postgres`, or a name under `.internal`/`.local`): never this
 * container's loopback, an address or a public name. No query string or
 * fragment: the pg driver reads connection settings from it (`host=`,
 * `sslmode=`…), which could send the connection elsewhere than the host
 * checked here (C10 review L4). Never the control plane's own
 * `DATABASE_URL`. The answers name the variable, never the value.
 *
 * `CP_DOCKER_REDIS_ADMIN_URL`: the shared Redis's administrative login (a
 * named ACL user allowed `ACL` and `SCAN`/`UNLINK`), used to make, save and
 * remove each shop's own user and, on removal, its keys (docker/redis-acl.ts).
 * The same host rules as the Postgres one; never the control plane's own
 * `REDIS_URL` login.
 *
 * `CP_DOCKER_S3_ADMIN_URL`: the object store's admin key (SeaweedFS's
 * `qt-iam-admin`) on its S3/IAM endpoint, `https://<key>:<secret>@files.<domain>`,
 * used to make, switch and remove each shop's own key and buckets
 * (docker/object-store.ts); never handed to a shop.
 */
const absolute = (what: string) =>
  z.string().regex(/^\/[A-Za-z0-9._/-]*$/, `must be an absolute path (${what})`)
const SHOP_NO_LIST = /^[1-9][0-9]{5,6}(?:,[1-9][0-9]{5,6})*$/

export const DOCKER_PROVISIONER_ENV = {
  CP_DOCKER_PG_ADMIN_URL: z
    .url({ protocol: /^postgres(ql)?$/, error: "must be a postgres:// URL" })
    .optional(),
  CP_DOCKER_REDIS_ADMIN_URL: z
    .url({ protocol: /^rediss?$/, error: "must be a redis:// URL" })
    .optional(),
  CP_DOCKER_S3_ADMIN_URL: z
    .url({ protocol: /^https$/, error: "must be an https:// URL" })
    .optional(),
  // The shops' image and their events Redis's, already on the host (`--pull never`);
  // pinned by digest in production
  CP_DOCKER_IMAGE: z.string().max(255).optional(),
  CP_DOCKER_REDIS_IMAGE: z.string().max(255).optional(),
  // The shops' storefront image (one for every shop, docs/08 "Vitrin imajı")
  CP_DOCKER_STOREFRONT_IMAGE: z.string().max(255).optional(),
  // The platform network: Postgres, PgBouncer, the shared Redis, this control plane
  CP_DOCKER_NETWORK: z.string().max(63).optional(),
  // This control plane's folder for the shops' stores, logs and backups
  CP_DOCKER_STATE_DIR: absolute("the state folder").optional(),
  // The shops' aliases' zone, listed in CP_TENANT_API_HOSTS as `.tenants.internal`
  CP_DOCKER_TENANT_ZONE: z.string().max(200).optional(),
  // Where a shop reaches this control plane on the platform network (its pull, its report)
  CP_DOCKER_CONTROL_PLANE_URL: z
    .url({ protocol: /^https?$/, error: "must be an http(s):// URL" })
    .optional(),
  // The platform's settings for every shop (0600; names on an allowlist, docker/shop-env.ts)
  CP_DOCKER_SHOP_ENV_FILE: absolute("the shared settings file").optional(),
  // `off` when the internal Postgres speaks no TLS (sslmode=disable on every shop URL)
  CP_DOCKER_PG_TLS: z.enum(["on", "off"]).optional(),
  // PgBouncer on the platform network, `host:port`; the running shops only
  CP_DOCKER_PG_POOLER: z
    .string()
    .refine((value) => internalHostPortProblem(value) === null, "must be an internal host:port")
    .optional(),
  // adr/0091 Ek 2026-11-30: `shared` (default, one process) or `split` (server + worker)
  // for every shop; CP_DOCKER_SPLIT_SHOPS lists the shop numbers split whatever the default
  CP_DOCKER_SHOP_LAYOUT: z.enum(["shared", "split"]).optional(),
  CP_DOCKER_SPLIT_SHOPS: z.string().regex(SHOP_NO_LIST, "must list shop numbers").optional(),
  // Unset: `docker` found on PATH at start
  CP_DOCKER_BIN: absolute("the docker CLI").optional(),
  // The own-domain maps the platform nginx reads (lib/domains/edge-maps-sync.ts;
  // compose's `edge-maps` volume). Unset: not written, nginx keeps what it has
  CP_EDGE_MAPS_DIR: absolute("the edge maps directory").optional(),
  // The platform's own names as nginx has them (compose: QT_DOMAIN,QT_STOREFRONT_DOMAIN):
  // never written into the maps, with PLATFORM_DOMAIN and STOREFRONT_DOMAIN
  CP_EDGE_PLATFORM_DOMAINS: z
    .string()
    .max(600)
    .regex(/^[a-z0-9.-]*(?:,[a-z0-9.-]*)*$/, "must list host names, comma-separated")
    .optional(),
  CP_DOCKER_BACKUP_SCRIPT: absolute("infra/backup/backup.sh").optional(),
  // Each role's container limits over the defaults (docker/limits.ts, docs/08)
  ...DOCKER_LIMITS_ENV,
}

const REQUIRED = [
  "CP_DOCKER_PG_ADMIN_URL",
  "CP_DOCKER_REDIS_ADMIN_URL",
  "CP_DOCKER_S3_ADMIN_URL",
  "CP_DOCKER_IMAGE",
  "CP_DOCKER_REDIS_IMAGE",
  "CP_DOCKER_STOREFRONT_IMAGE",
  "CP_DOCKER_NETWORK",
  "CP_DOCKER_STATE_DIR",
  "CP_DOCKER_CONTROL_PLANE_URL",
] as const

const DIGEST = /@sha256:[a-f0-9]{64}$/

const LABEL = "[a-z0-9](?:[a-z0-9-]*[a-z0-9])?"
// A service name, or a name in a zone of its own under .internal/.local
const INTERNAL_HOST = new RegExp(`^(?:${LABEL}|(?:${LABEL}\\.){2,}(?:internal|local))$`)
// The host and the cloud's metadata service, never a database here
const HOST_NAMES = /(?:^|\.)(?:docker\.internal|metadata\.google\.internal)$/
// A number the resolver reads as an address (`2130706433`, `0x7f000001`)
const NUMERIC = /^(?:0x[0-9a-f]*|\d+)$/
const LOOPBACK_NAMES = new Set(["localhost", "ip6-localhost", "ip6-loopback"])

/**
 * Why `host` is not a name on the platform's internal network (a service
 * name, or a name in a zone of its own under .internal/.local), or null:
 * never loopback, an address, the Docker host or a metadata service.
 */
export function internalHostProblem(value: string): string | null {
  const host = value.toLowerCase()
  return !INTERNAL_HOST.test(host) ||
    LOOPBACK_NAMES.has(host) ||
    NUMERIC.test(host) ||
    HOST_NAMES.test(host)
    ? "must name a host on the internal network"
    : null
}

/** `host:port` of an internal service (the pooler), or why not. */
export function internalHostPortProblem(value: string): string | null {
  const match = /^([^:]+):([1-9][0-9]{0,4})$/.exec(value)
  if (!match?.[1] || !match[2] || Number(match[2]) > 65_535) {
    return "must be host:port"
  }
  return internalHostProblem(match[1])
}

/** Why `value` may not be the Docker provisioner's admin URL, or null. */
export function dockerAdminUrlProblem(value: string): string | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return "must be a postgres:// URL"
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    return "must be a postgres:// URL"
  }
  if (url.search !== "" || url.hash !== "" || value.includes("?") || value.includes("#")) {
    return "must have no query string or fragment"
  }
  if (internalHostProblem(url.hostname)) {
    return "must name a host on the internal network (a service name or in a zone under .internal/.local)"
  }
  if (url.username === "" || url.pathname.length <= 1) {
    return "must name a user and a database"
  }
  return null
}

// A shop's user on the shared Redis (docker/redis-acl.ts shopRedisUser)
const SHOP_USER = /^qt-s\d+$/

function decodedUser(url: URL): string {
  try {
    return decodeURIComponent(url.username)
  } catch {
    return url.username
  }
}

/** Why `value` may not be the Docker provisioner's Redis admin URL, or null. */
export function dockerRedisAdminUrlProblem(value: string): string | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return "must be a redis:// URL"
  }
  if (url.protocol !== "redis:" && url.protocol !== "rediss:") {
    return "must be a redis:// URL"
  }
  if (url.search !== "" || url.hash !== "" || value.includes("?") || value.includes("#")) {
    return "must have no query string or fragment"
  }
  if (internalHostProblem(url.hostname)) {
    return "must name a host on the internal network (a service name or in a zone under .internal/.local)"
  }
  // A named user (never `default`, never a shop's `qt-s<no>`, which ensureUser would
  // reset) and its password; database 0 only (ACLs are server-wide)
  const user = decodedUser(url)
  if (user === "" || user === "default" || SHOP_USER.test(user) || url.password === "") {
    return "must name a user other than default or a shop's, and its password"
  }
  if (url.pathname !== "" && url.pathname !== "/" && url.pathname !== "/0") {
    return "must use database 0"
  }
  return null
}

/** Whether a Redis URL logs in as a shop's user. */
function redisUserIsShops(value: string): boolean {
  try {
    return SHOP_USER.test(decodedUser(new URL(value)))
  } catch {
    return false
  }
}

/** The same server and user (scheme, case, default port and encoding aside). */
function sameLogin(a: string, b: string, defaultPort = "5432"): boolean {
  const login = (value: string): string | null => {
    try {
      const url = new URL(value)
      const user = decodeURIComponent(url.username)
      return `${url.hostname.toLowerCase()}:${url.port || defaultPort}:${user}`
    } catch {
      return null
    }
  }
  const first = login(a)
  return first !== null && first === login(b)
}

type DockerVariable = keyof typeof DOCKER_PROVISIONER_ENV

type DockerEnv = Partial<Record<DockerVariable, string | undefined>> & {
  CP_PROVISIONER?: string | undefined
  DATABASE_URL?: string | undefined
  REDIS_URL?: string | undefined
  NODE_ENV?: string | undefined
}

/** The cross-variable rules, added to the control plane's schema; messages name variables only. */
export function checkDockerProvisionerEnv(
  env: DockerEnv,
  issue: (path: "CP_PROVISIONER" | DockerVariable, message: string) => void
): void {
  const docker = env.CP_PROVISIONER === "docker"
  // An allowlist: an unset NODE_ENV is neither (review M1)
  if (docker && env.NODE_ENV !== "production" && env.NODE_ENV !== "staging") {
    issue("CP_PROVISIONER", "docker is allowed on production and staging only")
  }
  for (const name of Object.keys(DOCKER_PROVISIONER_ENV) as DockerVariable[]) {
    if (env[name] === undefined) {
      if (docker && (REQUIRED as readonly string[]).includes(name)) {
        issue(name, "is required with CP_PROVISIONER=docker")
      }
    } else if (!docker) {
      issue(name, "is read with CP_PROVISIONER=docker only")
    }
  }
  // pg_hba admits a shop's runtime role through PgBouncer only (docs/08 "Rol sınırları")
  if (docker && env.NODE_ENV === "production" && env.CP_DOCKER_PG_POOLER === undefined) {
    issue("CP_DOCKER_PG_POOLER", "is required in production")
  }
  checkDockerValues(env, issue)
  const s3Problem = env.CP_DOCKER_S3_ADMIN_URL && s3AdminUrlProblem(env.CP_DOCKER_S3_ADMIN_URL)
  if (s3Problem) {
    issue("CP_DOCKER_S3_ADMIN_URL", s3Problem)
  }
  const redisAdmin = env.CP_DOCKER_REDIS_ADMIN_URL
  if (redisAdmin !== undefined) {
    const problem = dockerRedisAdminUrlProblem(redisAdmin)
    if (problem) {
      issue("CP_DOCKER_REDIS_ADMIN_URL", problem)
    }
    if (env.REDIS_URL !== undefined && sameLogin(redisAdmin, env.REDIS_URL, "6379")) {
      issue("CP_DOCKER_REDIS_ADMIN_URL", "must differ from REDIS_URL")
    }
    if (env.REDIS_URL !== undefined && redisUserIsShops(env.REDIS_URL)) {
      issue("CP_DOCKER_REDIS_ADMIN_URL", "REDIS_URL must not log in as a shop's user (qt-s<no>)")
    }
  }
  const admin = env.CP_DOCKER_PG_ADMIN_URL
  if (admin === undefined) {
    return
  }
  const problem = dockerAdminUrlProblem(admin)
  if (problem) {
    issue("CP_DOCKER_PG_ADMIN_URL", problem)
  }
  if (env.DATABASE_URL !== undefined && sameLogin(admin, env.DATABASE_URL)) {
    issue("CP_DOCKER_PG_ADMIN_URL", "must differ from DATABASE_URL")
  }
}

/** Each value's own shape, as the provisioner checks it again when it is made. */
function checkDockerValues(
  env: DockerEnv,
  issue: (path: DockerVariable, message: string) => void
): void {
  for (const name of [
    "CP_DOCKER_IMAGE",
    "CP_DOCKER_REDIS_IMAGE",
    "CP_DOCKER_STOREFRONT_IMAGE",
  ] as const) {
    const image = env[name]
    if (image !== undefined && imageRefProblem(image)) {
      issue(name, "must be an image reference")
    }
    // What runs in production is what was scanned: a retag on the host never changes it
    // (production, or an unset NODE_ENV, which counts as production)
    const live = !["staging", "development", "test"].includes(env.NODE_ENV ?? "")
    if (image !== undefined && live && !DIGEST.test(image)) {
      issue(name, "must be pinned by digest (@sha256:…) in production")
    }
  }
  if (env.CP_DOCKER_NETWORK !== undefined && networkNameProblem(env.CP_DOCKER_NETWORK)) {
    issue("CP_DOCKER_NETWORK", "must be a Docker network name")
  }
  const zone = env.CP_DOCKER_TENANT_ZONE
  if (zone !== undefined && zoneProblem(zone)) {
    issue("CP_DOCKER_TENANT_ZONE", "must be a zone of its own under .internal or .local")
  }
}
