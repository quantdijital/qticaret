import type Redis from "ioredis"
import { parseEnv } from "../../env"
import { registerProcessCache } from "../../cache/process-caches"
import { createRedisClient, shopNamespace } from "../../redis"

/**
 * A chat turn sent twice runs once (adr/0093 Ek 2026-12-03, review L1).
 * The panel makes one `turn_id` per message it sends and sends it again
 * with the same words only (the plain route after a failed stream, "Yeniden
 * dene"). Before the model is asked, the route claims the id for the
 * person (`SET NX`, ten minutes): a second request with it is refused
 * while the first runs and, once it answered, told the conversation it
 * went to. A turn that failed lets the id go, so sending again runs it.
 * The key is the person's id and the turn's; the value is `running` or the
 * conversation's id: never anyone's words. Without Redis (a developer's
 * machine) it lives in this process.
 */

export const TURN_CLAIM_TTL_MS = 10 * 60 * 1000
const RUNNING = "running"
const DONE = "done:"

export interface TurnClaimStore {
  /** Sets the value when the key is free; else answers the value there (null: it was set). */
  claim: (key: string, value: string, ttlMs: number) => Promise<string | null>
  put: (key: string, value: string, ttlMs: number) => Promise<void>
  /** The value there, null when the key is free; nothing is set. */
  peek: (key: string) => Promise<string | null>
  remove: (key: string) => Promise<void>
}

/** What a claim found: the turn is the caller's to run, still running, or answered. */
export type TurnClaim =
  { state: "claimed" } | { state: "running" } | { state: "done"; conversation_id: string }

const keyOf = (userId: string, turnId: string): string => `${userId}:${turnId}`

/** Claims the person's turn; another state means it is not run again. */
export async function claimTurn(
  store: TurnClaimStore,
  userId: string,
  turnId: string
): Promise<TurnClaim> {
  const found = await store.claim(keyOf(userId, turnId), RUNNING, TURN_CLAIM_TTL_MS)
  return found === null ? { state: "claimed" } : stateOf(found)
}

const stateOf = (found: string): Exclude<TurnClaim, { state: "claimed" }> =>
  found.startsWith(DONE) && found.length > DONE.length
    ? { state: "done", conversation_id: found.slice(DONE.length) }
    : { state: "running" }

/** Where the person's turn stands, read without claiming it; `unknown` when none is held. */
export type TurnStatus =
  { status: "running" } | { status: "done"; conversation_id: string } | { status: "unknown" }

/**
 * The person's turn as a page waiting on it reads it (`GET …/turns/:turn_id`):
 * still running, answered into a conversation, or not held (failed, lapsed,
 * never sent, or another person's).
 */
export async function readTurn(
  store: TurnClaimStore,
  userId: string,
  turnId: string
): Promise<TurnStatus> {
  const found = await store.peek(keyOf(userId, turnId))
  if (found === null) {
    return { status: "unknown" }
  }
  const state = stateOf(found)
  return state.state === "done"
    ? { status: "done", conversation_id: state.conversation_id }
    : { status: "running" }
}

/** The turn answered: a repeat of it is told the conversation it went to. */
export async function finishTurn(
  store: TurnClaimStore,
  userId: string,
  turnId: string,
  conversationId: string
): Promise<void> {
  await store.put(keyOf(userId, turnId), `${DONE}${conversationId}`, TURN_CLAIM_TTL_MS)
}

/** The turn failed and kept nothing: sending it again runs it. */
export async function releaseTurn(
  store: TurnClaimStore,
  userId: string,
  turnId: string
): Promise<void> {
  await store.remove(keyOf(userId, turnId))
}

export function createRedisTurnClaimStore(redis: Redis, prefix: string): TurnClaimStore {
  const key = (id: string) => `${prefix}${id}`
  return {
    claim: async (id, value, ttlMs) => {
      const set = await redis.set(key(id), value, "PX", ttlMs, "NX")
      if (set === "OK") {
        return null
      }
      // Lapsed between the two calls: still not this request's to run
      return (await redis.get(key(id))) ?? RUNNING
    },
    put: async (id, value, ttlMs) => {
      await redis.set(key(id), value, "PX", ttlMs)
    },
    peek: (id) => redis.get(key(id)),
    remove: async (id) => {
      await redis.del(key(id))
    },
  }
}

export function createMemoryTurnClaimStore(now: () => number = Date.now): TurnClaimStore {
  const values = new Map<string, { value: string; until: number }>()
  const live = (id: string) => {
    const entry = values.get(id)
    if (entry && entry.until <= now()) {
      values.delete(id)
      return undefined
    }
    return entry
  }
  return {
    claim: (id, value, ttlMs) => {
      const entry = live(id)
      if (entry) {
        return Promise.resolve(entry.value)
      }
      values.set(id, { value, until: now() + ttlMs })
      return Promise.resolve(null)
    },
    put: (id, value, ttlMs) => {
      values.set(id, { value, until: now() + ttlMs })
      return Promise.resolve()
    },
    peek: (id) => Promise.resolve(live(id)?.value ?? null),
    remove: (id) => {
      values.delete(id)
      return Promise.resolve()
    },
  }
}

let shared: TurnClaimStore | undefined
// Without Redis the store is the process's: a bundled test run gives each spec file a fresh one
registerProcessCache(() => {
  shared = undefined
})

/** The tenant's store: Redis when configured, else this process's memory. */
export function turnClaimStore(): TurnClaimStore {
  if (shared) {
    return shared
  }
  const env = parseEnv()
  const prefix = `qt:aichatturn:${shopNamespace(env)}:`
  shared = env.REDIS_URL
    ? createRedisTurnClaimStore(createRedisClient(env.REDIS_URL, "ai_chat_turn"), prefix)
    : createMemoryTurnClaimStore()
  return shared
}
