import { createRedisClient, tenantNamespace } from "@qticaret/server-kit"
import { parseEnv } from "../env"

/**
 * Where the entry gate's one-time codes wait (adr/0094 Ek 2026-12-11 §5,
 * KVKK §5: Redis, ten minutes): per address's keyed hash, the code's keyed
 * hash and its tries, never the code or the address. A new code replaces
 * the one before (its tries start again; the per-address limit of three
 * codes an hour bounds that). Redis under the control plane's namespace;
 * process memory without Redis (development and test only: deployed, the
 * env requires `REDIS_URL`).
 */
export interface EntryCodeTry {
  hash: string
  tries: number
}

export interface EntryCodeStore {
  /** The address's code from now on, for `ttlMs`. */
  put: (emailHash: string, codeHash: string, ttlMs: number) => Promise<void>
  /**
   * One try at the address's code: its hash and this try's number (1 for
   * the first), or null when there is none or this try is past `maxTries`
   * (the code is then dropped). Counted at once, in one step: tries sent
   * together are each counted.
   */
  take: (emailHash: string, maxTries: number) => Promise<EntryCodeTry | null>
  /**
   * The code `take` handed out used up (right, or missed on its last try):
   * dropped only while it is still the one waiting (compare and delete, in
   * one step). A new code asked for meanwhile is kept (security review L1,
   * PR #746).
   */
  drop: (emailHash: string, codeHash: string) => Promise<void>
}

// Drop the code only while its hash is the one seen: one step
const DROP_SCRIPT = `
if redis.call("HGET", KEYS[1], "h") == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`

// Read the hash, count the try, drop the code past its tries: one step
const TAKE_SCRIPT = `
local code = redis.call("HGET", KEYS[1], "h")
if not code then
  return false
end
local tries = redis.call("HINCRBY", KEYS[1], "t", 1)
if tries > tonumber(ARGV[1]) then
  redis.call("DEL", KEYS[1])
  return false
end
return { code, tries }
`

type Redis = ReturnType<typeof createRedisClient>
type WithTake = Redis & {
  appEntryTake: (key: string, maxTries: string) => Promise<[string, number] | null>
  appEntryDrop: (key: string, codeHash: string) => Promise<number>
}

export function createRedisEntryCodeStore(redis: Redis, prefix: string): EntryCodeStore {
  redis.defineCommand("appEntryTake", { numberOfKeys: 1, lua: TAKE_SCRIPT })
  redis.defineCommand("appEntryDrop", { numberOfKeys: 1, lua: DROP_SCRIPT })
  const client = redis as WithTake
  const keyOf = (emailHash: string) => `${prefix}code:${emailHash}`
  return {
    put: async (emailHash, codeHash, ttlMs) => {
      const key = keyOf(emailHash)
      await client.multi().del(key).hset(key, "h", codeHash, "t", "0").pexpire(key, ttlMs).exec()
    },
    take: async (emailHash, maxTries) => {
      const taken = await client.appEntryTake(keyOf(emailHash), String(maxTries))
      // An integer reply comes back as a number
      return taken ? { hash: taken[0], tries: taken[1] } : null
    },
    drop: async (emailHash, codeHash) => {
      await client.appEntryDrop(keyOf(emailHash), codeHash)
    },
  }
}

export function createMemoryEntryCodeStore(now: () => number = Date.now): EntryCodeStore {
  const codes = new Map<string, { hash: string; tries: number; until: number }>()
  return {
    put: (emailHash, codeHash, ttlMs) => {
      codes.set(emailHash, { hash: codeHash, tries: 0, until: now() + ttlMs })
      return Promise.resolve()
    },
    take: (emailHash, maxTries) => {
      const entry = codes.get(emailHash)
      if (!entry || entry.until <= now()) {
        codes.delete(emailHash)
        return Promise.resolve(null)
      }
      entry.tries += 1
      if (entry.tries > maxTries) {
        codes.delete(emailHash)
        return Promise.resolve(null)
      }
      return Promise.resolve({ hash: entry.hash, tries: entry.tries })
    },
    drop: (emailHash, codeHash) => {
      if (codes.get(emailHash)?.hash === codeHash) {
        codes.delete(emailHash)
      }
      return Promise.resolve()
    },
  }
}

let shared: EntryCodeStore | undefined

/** The control plane's code store: Redis when configured, else this process's memory. */
export function entryCodeStore(onRedisError: (error: unknown) => void = () => undefined) {
  if (shared) {
    return shared
  }
  const env = parseEnv()
  const namespace = tenantNamespace(env.DATABASE_URL, env.NODE_ENV, process.env["QT_TEST_RUN"])
  shared = env.REDIS_URL
    ? createRedisEntryCodeStore(
        createRedisClient(env.REDIS_URL, onRedisError),
        `qt:cp-app-entry:${namespace}:`
      )
    : createMemoryEntryCodeStore()
  return shared
}
