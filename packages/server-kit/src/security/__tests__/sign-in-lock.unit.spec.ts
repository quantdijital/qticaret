import {
  SIGN_IN_LOCK_POLICY,
  applyAttempt,
  createMemorySignInLockStore,
  createRedisSignInLockStore,
  lockFor,
  withSignInLockFallback,
} from "../sign-in-lock"
import type { SignInLockStore } from "../sign-in-lock"

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** `count` attempts at `now`, each let through; the last one's answer. */
async function attempts(store: SignInLockStore, key: string, count: number, now: number) {
  let last = await store.attempt(key, now)
  for (let index = 1; index < count; index++) {
    last = await store.attempt(key, now)
  }
  return last
}

describe("sign-in lock policy", () => {
  it("lets ten failures through freely, then locks for 1, 5 and 30 minutes, capped at 30", () => {
    expect(SIGN_IN_LOCK_POLICY.freeFailures).toBe(10)
    expect([1, 10, 11, 12, 13, 14, 50].map((failures) => lockFor(failures))).toEqual([
      0,
      0,
      MINUTE,
      5 * MINUTE,
      30 * MINUTE,
      30 * MINUTE,
      30 * MINUTE,
    ])
  })

  it("refuses while locked and changes nothing, so polling never extends the lock", () => {
    const state = { failures: 11, lockedUntil: 1000 + MINUTE }

    const result = applyAttempt(state, 1000 + 30_000)

    expect(result.attempt).toEqual({ allowed: false, retryAfterMs: 30_000 })
    expect(result.state).toBe(state)
  })
})

describe("createMemorySignInLockStore", () => {
  it("locks at the eleventh failure, refuses during the lock, and steps up after it", async () => {
    const store = createMemorySignInLockStore()
    const start = 1_000_000

    expect(await attempts(store, "k", 10, start)).toEqual({
      allowed: true,
      failures: 10,
      lockMs: 0,
    })
    expect(await store.attempt("k", start)).toEqual({ allowed: true, failures: 11, lockMs: MINUTE })
    // Refused for the rest of the minute, however often it is tried
    for (let second = 0; second < 60; second += 10) {
      expect(await store.attempt("k", start + second * 1000)).toEqual({
        allowed: false,
        retryAfterMs: MINUTE - second * 1000,
      })
    }
    // After it, the next failure locks for five minutes, then thirty, then thirty again
    expect(await store.attempt("k", start + MINUTE)).toMatchObject({ lockMs: 5 * MINUTE })
    expect(await store.attempt("k", start + 6 * MINUTE)).toMatchObject({ lockMs: 30 * MINUTE })
    expect(await store.attempt("k", start + 36 * MINUTE)).toMatchObject({
      failures: 14,
      lockMs: 30 * MINUTE,
    })
  })

  it("starts over after a sign-in that succeeds", async () => {
    const store = createMemorySignInLockStore()
    await attempts(store, "k", 11, 0)

    expect(await store.clear("k")).toBe(11)
    expect(await store.attempt("k", 0)).toEqual({ allowed: true, failures: 1, lockMs: 0 })
    expect(await store.clear("none")).toBe(0)
  })

  it("forgets the count 24 hours after the last counted attempt, not the first", async () => {
    const store = createMemorySignInLockStore()
    await attempts(store, "k", 9, 0)
    // A failure 20 hours on keeps the window open from there
    await store.attempt("k", 20 * HOUR)

    expect(await store.attempt("k", 20 * HOUR + 23 * HOUR)).toMatchObject({
      failures: 11,
      lockMs: MINUTE,
    })
    expect(await store.attempt("k", 20 * HOUR + 23 * HOUR + 25 * HOUR)).toEqual({
      allowed: true,
      failures: 1,
      lockMs: 0,
    })
  })

  it("keeps identities apart", async () => {
    const store = createMemorySignInLockStore()
    await attempts(store, "a", 11, 0)

    expect(await store.attempt("b", 0)).toEqual({ allowed: true, failures: 1, lockMs: 0 })
  })

  it("claims a notice once a day per identity", async () => {
    const store = createMemorySignInLockStore()

    expect(await store.claimNotice("k", 0)).toBe(true)
    expect(await store.claimNotice("k", 23 * HOUR)).toBe(false)
    expect(await store.claimNotice("other", 23 * HOUR)).toBe(true)
    expect(await store.claimNotice("k", 24 * HOUR)).toBe(true)
  })

  it("past its cap drops the oldest identity", async () => {
    const store = createMemorySignInLockStore(SIGN_IN_LOCK_POLICY, 2)
    await store.attempt("a", 0)
    await store.attempt("b", 0)
    await store.attempt("c", 0)

    expect(await store.clear("a")).toBe(0)
    expect(await store.clear("c")).toBe(1)
  })
})

describe("createMemorySignInLockStore under a flood", () => {
  it("keeps a locked identity when others push past the cap", async () => {
    const store = createMemorySignInLockStore(SIGN_IN_LOCK_POLICY, 3)
    await attempts(store, "victim", 11, 0)
    for (const key of ["a", "b", "c", "d"]) {
      await store.attempt(key, 0)
    }

    expect(await store.attempt("victim", 0)).toEqual({ allowed: false, retryAfterMs: MINUTE })
  })
})

describe("createRedisSignInLockStore", () => {
  const fakeRedis = (answers: { attempt?: [number, number, number]; set?: unknown }) => {
    const calls: unknown[][] = []
    const client = {
      defineCommand: jest.fn(),
      set: jest.fn((...args: unknown[]) => {
        calls.push(["set", ...args])
        return Promise.resolve(answers.set ?? null)
      }),
      signInLockAttempt: jest.fn((...args: unknown[]) => {
        calls.push(["attempt", ...args])
        return Promise.resolve(answers.attempt ?? [1, 0, 1])
      }),
      signInLockClear: jest.fn((...args: unknown[]) => {
        calls.push(["clear", ...args])
        return Promise.resolve(4)
      }),
    }
    return { client, calls }
  }

  it("sends the policy with each attempt under the namespace, and reads its answer", async () => {
    const { client, calls } = fakeRedis({ attempt: [1, MINUTE, 11] })
    const store = createRedisSignInLockStore(client, "qt:rl:shop:")

    expect(await store.attempt("abc", 5)).toEqual({ allowed: true, failures: 11, lockMs: MINUTE })
    expect(calls[0]).toEqual([
      "attempt",
      "qt:rl:shop:signin:lock:abc",
      "5",
      "10",
      String(24 * HOUR),
      String(MINUTE),
      String(5 * MINUTE),
      String(30 * MINUTE),
    ])
    expect(client.defineCommand).toHaveBeenCalledTimes(2)
  })

  it("reads a refusal, a clear and a notice claim", async () => {
    const { client, calls } = fakeRedis({ attempt: [0, 42_000, 11], set: "OK" })
    const store = createRedisSignInLockStore(client, "p:")

    expect(await store.attempt("k", 0)).toEqual({ allowed: false, retryAfterMs: 42_000 })
    expect(await store.clear("k")).toBe(4)
    expect(await store.claimNotice("k", 0)).toBe(true)
    expect(calls.slice(1)).toEqual([
      ["clear", "p:signin:lock:k"],
      ["set", "p:signin:notice:k", "1", "PX", 24 * HOUR, "NX"],
    ])
  })
})

describe("withSignInLockFallback", () => {
  it("counts in memory while the primary fails, and tries it again after the cooldown", async () => {
    let now = 0
    const failing: SignInLockStore = {
      attempt: jest.fn(() => Promise.reject(new Error("redis down"))),
      clear: jest.fn(() => Promise.reject(new Error("redis down"))),
      claimNotice: jest.fn(() => Promise.reject(new Error("redis down"))),
    }
    const onError = jest.fn()
    const store = withSignInLockFallback(failing, createMemorySignInLockStore(), {
      now: () => now,
      onError,
    })

    expect(await store.attempt("k", 0)).toEqual({ allowed: true, failures: 1, lockMs: 0 })
    expect(await store.attempt("k", 0)).toEqual({ allowed: true, failures: 2, lockMs: 0 })
    expect(onError).toHaveBeenCalledTimes(1)
    now = 30_000
    await store.attempt("k", 0)
    expect(failing.attempt).toHaveBeenCalledTimes(2)
  })
})
