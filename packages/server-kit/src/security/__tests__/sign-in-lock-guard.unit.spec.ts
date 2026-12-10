import { EventEmitter } from "node:events"
import { createMemorySignInLockStore } from "../sign-in-lock"
import type { SignInLockStore } from "../sign-in-lock"
import { signInEmailOf, signInLockGuard } from "../sign-in-lock-guard"
import type { SignInLockGuardOptions } from "../sign-in-lock-guard"

interface Req {
  body: unknown
}

class Res extends EventEmitter {
  statusCode = 200
  refusedFor: number | null = null
  answer(status: number) {
    this.statusCode = status
    this.emit("finish")
  }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

function setUp(store: SignInLockStore = createMemorySignInLockStore()) {
  let now = 1_000_000
  const events = {
    locked: jest.fn(),
    notify: jest.fn(),
    unlocked: jest.fn(),
    error: jest.fn(),
  }
  const options: SignInLockGuardOptions<Req, Res> = {
    store: () => store,
    identity: (req) => {
      const email = signInEmailOf(req.body)
      return email ? { email, key: `h:${email}` } : null
    },
    refuse: (_req, res, seconds) => {
      res.refusedFor = seconds
    },
    onLocked: events.locked,
    notify: events.notify,
    onUnlocked: events.unlocked,
    onError: events.error,
    now: () => now,
  }
  const guard = signInLockGuard(options)
  /** One sign-in: the status the handler would answer, or the guard's refusal. */
  const signIn = async (email: string, status: number) => {
    const res = new Res()
    const next = jest.fn()
    await guard({ body: { email, password: "irrelevant" } }, res, next)
    if (next.mock.calls.length > 0) {
      res.answer(status)
      await flush()
      return { status, refusedFor: null }
    }
    return { status: 429, refusedFor: res.refusedFor }
  }
  return {
    signIn,
    events,
    advance: (ms: number) => {
      now += ms
    },
  }
}

describe("signInEmailOf", () => {
  it("normalises the address and ignores anything else", () => {
    expect(signInEmailOf({ email: "  Ayse@Example.COM " })).toBe("ayse@example.com")
    expect(signInEmailOf({ email: "  " })).toBeNull()
    expect(signInEmailOf({ email: 5 })).toBeNull()
    expect(signInEmailOf(null)).toBeNull()
  })
})

describe("signInLockGuard", () => {
  it("refuses the twelfth try within the minute, the right password too, and tells the owner once", async () => {
    const { signIn, events } = setUp()
    for (let index = 0; index < 10; index++) {
      expect((await signIn("owner@example.com", 401)).status).toBe(401)
    }
    expect(events.locked).not.toHaveBeenCalled()

    expect((await signIn("Owner@Example.com ", 401)).status).toBe(401)
    expect(events.locked).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ minutes: 1, failures: 11 })
    )
    expect(events.notify).toHaveBeenCalledTimes(1)

    // The right password is not even read
    expect(await signIn("owner@example.com", 200)).toEqual({ status: 429, refusedFor: 60 })
  })

  it("does not extend a lock with refused tries, and steps up only on real failures after it", async () => {
    const { signIn, events, advance } = setUp()
    for (let index = 0; index < 11; index++) {
      await signIn("owner@example.com", 401)
    }
    advance(50_000)
    expect((await signIn("owner@example.com", 401)).refusedFor).toBe(10)
    advance(10_000)

    expect((await signIn("owner@example.com", 401)).status).toBe(401)
    expect(events.locked).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ minutes: 5 })
    )
    // One notice a day, however often it locks
    expect(events.notify).toHaveBeenCalledTimes(1)
  })

  it("starts over after a sign-in that succeeds once a lock has passed, and says so", async () => {
    const { signIn, events, advance } = setUp()
    for (let index = 0; index < 11; index++) {
      await signIn("owner@example.com", 401)
    }
    advance(60_000)

    expect((await signIn("owner@example.com", 200)).status).toBe(200)
    expect(events.unlocked).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ key: "h:owner@example.com" }),
      11
    )
    for (let index = 0; index < 10; index++) {
      expect((await signIn("owner@example.com", 401)).status).toBe(401)
    }
  })

  it("reports a lock its attempt set when the answer is not a wrong password, or never came", async () => {
    const store = createMemorySignInLockStore()
    const { signIn, events } = setUp(store)
    for (let index = 0; index < 10; index++) {
      await signIn("owner@example.com", 401)
    }

    expect((await signIn("owner@example.com", 500)).status).toBe(500)
    expect(events.locked).toHaveBeenCalledTimes(1)

    const other = createMemorySignInLockStore()
    const guard = signInLockGuard({
      store: () => other,
      identity: () => ({ email: "x@example.com", key: "x" }),
      refuse: () => undefined,
      onLocked: events.locked,
      notify: events.notify,
      onUnlocked: events.unlocked,
      onError: events.error,
    })
    const gone = new Res()
    for (let index = 0; index < 11; index++) {
      await guard({ body: {} }, gone, jest.fn())
    }
    gone.emit("close")
    await flush()
    expect(events.locked).toHaveBeenCalledTimes(2)
  })

  it("counts an address without a login the same way", async () => {
    const { signIn } = setUp()
    for (let index = 0; index < 11; index++) {
      await signIn("nobody@example.com", 401)
    }

    expect((await signIn("nobody@example.com", 401)).refusedFor).toBe(60)
  })

  it("a correct password as the eleventh try clears the lock it set", async () => {
    const { signIn, events } = setUp()
    for (let index = 0; index < 10; index++) {
      await signIn("owner@example.com", 401)
    }

    expect((await signIn("owner@example.com", 200)).status).toBe(200)
    expect(events.locked).not.toHaveBeenCalled()
    expect(events.unlocked).not.toHaveBeenCalled()
    expect((await signIn("owner@example.com", 401)).status).toBe(401)
  })

  it("lets a sign-in through when its store fails, and passes one without an e-mail", async () => {
    const broken: SignInLockStore = {
      attempt: () => Promise.reject(new Error("down")),
      clear: () => Promise.reject(new Error("down")),
      claimNotice: () => Promise.reject(new Error("down")),
    }
    const { signIn, events } = setUp(broken)

    expect((await signIn("owner@example.com", 401)).status).toBe(401)
    expect((await signIn("", 400)).status).toBe(400)
    expect(events.error).toHaveBeenCalledTimes(1)
  })
})
