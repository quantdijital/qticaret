import { createHash } from "node:crypto"
import { createRedisClient } from "@qticaret/server-kit"
import { ProvisioningError } from "../provisioner"
import type { DockerShop } from "./names"

/**
 * A Docker shop's own login on the shared Redis (F16 security review,
 * docs/08 "Paylaşılan Redis'te mağazanın anahtar aileleri"): one ACL user
 * per shop, its keys listed family by family under the shop's namespace
 * (deployed, the shop's TENANT_ID), no channel, and only the commands the
 * backend sends there. A shop that is broken into reads, writes, scans or
 * subscribes to nothing of another shop's.
 *
 * What is not on the shared Redis: the event bus, the workflow engine and
 * Medusa's cache module live on the shop's own Redis (`EVENTS_REDIS_URL`,
 * runtime.ts): their `staging:`, `dtrx:` and `orchestrator:` names take no
 * prefix, and the cache invalidates with SCAN, which an ACL cannot fence
 * (SCAN and KEYS return every key name whatever the user's patterns).
 *
 * Persistence: the shared Redis keeps its users in an ACL file (`aclfile`),
 * so a restart of it brings every shop's user back; the user is written
 * with `ACL SETUSER` and saved with `ACL SAVE` (refused by a Redis without
 * an ACL file: a provisioning error, never a user that vanishes on the
 * next restart). The same rules are applied again at every setup, start
 * and command: idempotent (`reset` first), so a stale or restored file
 * converges. A changed user keeps its open connections (Redis 7).
 */

/** The shop's user on the shared Redis: its number only. */
export const shopRedisUser = (shop: DockerShop): string => `qt-s${shop.shop_no}`

/**
 * The shop's key families on the shared Redis (backend medusa-config.ts and
 * lib/*: locks, sessions, rate limits, its stores, the version keys), each
 * `qt:<family>:<ns>:`. Never `qt:*:<ns>:*`: `*` crosses `:`.
 */
export const SHOP_REDIS_FAMILIES = [
  "lock",
  "web",
  "rl",
  "staff",
  "support",
  "sfs",
  "aiconv",
  "if",
  "redirects",
  "seo",
  "settings",
  "control-plane",
  "credentials",
  "staff-roles",
  "search-synonyms",
  // the control plane's signed requests' nonces (lib/control-plane/nonces.ts)
  "nonce",
  // the storefront chat's turn claims (lib/ai/chat/turn-claim.ts)
  "aichatturn",
  // the marketplaces' rate buckets (lib/marketplaces/rate-limit.ts)
  "mp",
] as const

/**
 * The shop's key prefixes whose namespace comes before the family
 * (`qt:<ns>:<suffix>`): the booking reconcile's attempts.
 */
export const SHOP_REDIS_NS_FIRST_SUFFIXES = ["booking:reconcile:fail:"] as const

// The shop's namespace when deployed: its id (names.ts already checked it), no glob character
const NAMESPACE = /^ten_[0-9A-Z]{26}$/

/** Every key prefix of the shop on the shared Redis. */
export function shopKeyPrefixes(shop: DockerShop): string[] {
  const ns = shop.tenant_id
  if (!NAMESPACE.test(ns)) {
    throw new ProvisioningError("provisioning.tenant_id_invalid")
  }
  return [
    ...SHOP_REDIS_FAMILIES.map((family) => `qt:${family}:${ns}:`),
    // The booking reconcile's attempts: the namespace before the family
    ...SHOP_REDIS_NS_FIRST_SUFFIXES.map((suffix) => `qt:${ns}:${suffix}`),
  ]
}

/**
 * The commands the backend sends to the shared Redis (ioredis, connect-redis,
 * locking-redis, our stores), nothing else: no admin or dangerous command, no
 * SCAN/KEYS/RANDOMKEY (they show every shop's key names), no pub/sub, no
 * blocking command, no SCRIPT/FUNCTION (EVAL and EVALSHA only: Redis checks
 * the keys a script touches against the user's patterns).
 */
export const SHOP_REDIS_COMMANDS = [
  // strings and keys
  "get",
  "set",
  "mget",
  "del",
  "incr",
  "expire",
  "pexpire",
  "pttl",
  // lists (provider failure log), sets (assistant conversations), sorted sets (staff, support)
  "lpush",
  "ltrim",
  "lrange",
  "sadd",
  "smembers",
  "zadd",
  "zrem",
  "zrange",
  "zremrangebyscore",
  // hashes (staff re-auth windows; in Lua, which Redis checks against the
  // user too: the staff sign-in lock, the marketplaces' rate buckets)
  "hset",
  "hget",
  "hmget",
  "hdel",
  // MULTI/EXEC (support, staff, failure log); Lua for locks, rate limits, staff
  "multi",
  "exec",
  "discard",
  "eval",
  "evalsha",
  // the connection: what ioredis sends on connect, and its own checks
  "ping",
  "client|setinfo",
  "client|setname",
] as const

/** `ACL SETUSER <user> …`'s rules: everything reset, then only what is listed. */
export function shopAclRules(shop: DockerShop, password: string): string[] {
  if (!/^[0-9a-f]{64}$/.test(password)) {
    throw new ProvisioningError("provisioning.secrets_missing")
  }
  return [
    "reset",
    "resetchannels",
    "on",
    // Only the hash reaches Redis: never the password in its command stream
    `#${createHash("sha256").update(password).digest("hex")}`,
    ...shopKeyPrefixes(shop).map((prefix) => `~${prefix}*`),
    "-@all",
    ...SHOP_REDIS_COMMANDS.map((command) => `+${command}`),
  ]
}

/** The shop's URL on the shared Redis: its user and password on the admin URL's server. */
export function shopRedisUrl(adminUrl: string, shop: DockerShop, password: string): string {
  const admin = new URL(adminUrl)
  return `${admin.protocol}//${shopRedisUser(shop)}:${password}@${admin.host}`
}

/** The password in the shop's stored URL, when it is that shop's user's. */
export function redisPasswordOf(url: string | undefined, shop: DockerShop): string | null {
  if (!url) {
    return null
  }
  try {
    const parsed = new URL(url)
    return decodeURIComponent(parsed.username) === shopRedisUser(shop) && parsed.password !== ""
      ? decodeURIComponent(parsed.password)
      : null
  } catch {
    return null
  }
}

/** The part of an ioredis client the admin work uses. */
export interface AdminRedis {
  call: (command: string, ...args: string[]) => Promise<unknown>
  quit: () => Promise<unknown>
}

export type AdminRedisFactory = (url: string) => AdminRedis

// Its own client: ACL SAVE writes a file and a SCAN page of a large Redis
// takes longer than the shops' 500 ms; no ready check (its INFO is ours to send)
const adminClient: AdminRedisFactory = (url) =>
  createRedisClient(
    url,
    () => {
      // The failure reaches the caller as a code; the URL and its error stay out of logs
    },
    { readyCheck: false, commandTimeoutMs: 10_000 }
  )

/**
 * The oldest release of each line whose Lua sandbox holds (a shop may
 * EVAL: CVE-2025-49844, -46817, -46818, -46819 fixed in 7.2.11, 7.4.6,
 * 8.0.4, 8.2.2). Any other line, or older: refused.
 */
const PATCHED: Readonly<Record<string, number>> = { "7.2": 11, "7.4": 6, "8.0": 4, "8.2": 2 }

/** Why the shared Redis's `redis_version` may not host shops' users, or null. */
export function redisVersionProblem(version: string): string | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
  if (!match) {
    return "unknown version"
  }
  const [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const line = `${String(major)}.${String(minor)}`
  const oldest = PATCHED[line]
  if (oldest !== undefined) {
    return patch >= oldest ? null : `${line} before ${line}.${String(oldest)}`
  }
  // A line newer than every listed one carries the fixes
  return major > 8 || (major === 8 && minor > 2) ? null : `${line} is not a supported line`
}

function versionOf(info: unknown): string {
  const match = typeof info === "string" ? /^redis_version:(\S+)$/m.exec(info) : null
  return match?.[1] ?? ""
}

// A full pass over a large shared Redis (1000 keys a round) stays bounded
const SCAN_COUNT = "1000"
const MAX_SCAN_ROUNDS = 20_000

/** The shared Redis's admin side of a shop's login (`CP_DOCKER_REDIS_ADMIN_URL`). */
export class ShopRedisAcl {
  constructor(
    private readonly adminUrl: string,
    private readonly connect: AdminRedisFactory = adminClient
  ) {}

  private async withAdmin<T>(work: (redis: AdminRedis) => Promise<T>, code: string): Promise<T> {
    const redis = this.connect(this.adminUrl)
    try {
      return await work(redis)
    } catch (error) {
      throw error instanceof ProvisioningError ? error : new ProvisioningError(code)
    } finally {
      await redis.quit().catch(() => undefined)
    }
  }

  /**
   * The shop's user as its rules say, saved to the ACL file; refused on a
   * Redis whose Lua sandbox is not patched (redisVersionProblem).
   */
  async ensureUser(shop: DockerShop, password: string): Promise<void> {
    const rules = shopAclRules(shop, password)
    await this.withAdmin(async (redis) => {
      if (redisVersionProblem(versionOf(await redis.call("INFO", "server")))) {
        throw new ProvisioningError("provisioning.redis_version_unsupported")
      }
      await redis.call("ACL", "SETUSER", shopRedisUser(shop), ...rules)
      await redis.call("ACL", "SAVE")
    }, "provisioning.redis_acl_failed")
  }

  /**
   * The shop's user switched off and saved, then its open connections
   * closed (Redis keeps a switched-off user's connections): a stopped
   * shop's password opens nothing. `ensureUser` switches it on again.
   */
  async disableUser(shop: DockerShop): Promise<void> {
    await this.withAdmin(async (redis) => {
      const user = shopRedisUser(shop)
      // A user that is not there (never made, or removed) is left alone
      if ((await redis.call("ACL", "GETUSER", user)) === null) {
        return
      }
      await redis.call("ACL", "SETUSER", user, "off")
      await redis.call("ACL", "SAVE")
      await redis.call("CLIENT", "KILL", "USER", user)
    }, "provisioning.redis_acl_failed")
  }

  /**
   * The shop's user gone (its open connections with it) and saved, then its
   * keys: one bounded SCAN as the admin, each key checked against the shop's
   * prefixes and UNLINKed. Never FLUSH; another shop's key is never touched.
   */
  async removeUser(shop: DockerShop): Promise<void> {
    const prefixes = shopKeyPrefixes(shop)
    await this.withAdmin(async (redis) => {
      await redis.call("ACL", "DELUSER", shopRedisUser(shop))
      // The keys go even when saving fails; the failure is thrown at the end
      const saved = await redis.call("ACL", "SAVE").then(
        () => true,
        () => false
      )
      let cursor = "0"
      for (let round = 0; round < MAX_SCAN_ROUNDS; round++) {
        const answer = await redis.call(
          "SCAN",
          cursor,
          "MATCH",
          `*:${shop.tenant_id}:*`,
          "COUNT",
          SCAN_COUNT
        )
        const [next, keys] = scanAnswer(answer)
        const own = keys.filter((key) => prefixes.some((prefix) => key.startsWith(prefix)))
        if (own.length > 0) {
          await redis.call("UNLINK", ...own)
        }
        if (next === "0") {
          if (!saved) {
            throw new ProvisioningError("provisioning.redis_acl_failed")
          }
          return
        }
        cursor = next
      }
      throw new ProvisioningError("provisioning.redis_cleanup_incomplete")
    }, "provisioning.redis_acl_failed")
  }
}

function scanAnswer(answer: unknown): [string, string[]] {
  if (
    Array.isArray(answer) &&
    typeof answer[0] === "string" &&
    Array.isArray(answer[1]) &&
    (answer[1] as unknown[]).every((key) => typeof key === "string")
  ) {
    return [answer[0], answer[1] as string[]]
  }
  throw new ProvisioningError("provisioning.redis_acl_failed")
}
