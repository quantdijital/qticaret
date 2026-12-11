import { createHmac } from "node:crypto"
import { APP_ENTRY_CODE_MAX_TRIES, APP_ENTRY_CODE_TTL_MS } from "@qticaret/types/control-plane"
import type { AppEntryShop } from "@qticaret/types/control-plane"
import { createMemoryEntryCodeStore } from "../code-store"
import { newEntryCode, requestEntryCode, verifyEntryCode } from "../codes"
import type { EntryDeps } from "../codes"

// A test key only: the real one is CP_HASH_KEY
const KEY = Buffer.alloc(32, 7)
const keyed = (value: string) => createHmac("sha256", KEY).update(value).digest("hex")

const STAFF = "Sahip@Atolye.test"
const STRANGER = "kimse@baska.test"
const SHOP: AppEntryShop = {
  code: "atolye",
  name: "Atölye",
  panel_url: "https://atolye.platform.example",
}

function setup(options: { failSend?: boolean } = {}) {
  let clock = 1_000_000
  const store = createMemoryEntryCodeStore(() => clock)
  const sent: { email: string; code: string }[] = []
  const shopsOf = jest.fn((emailHash: string) =>
    Promise.resolve(emailHash === keyed(STAFF.trim().toLowerCase()) ? [SHOP] : [])
  )
  let next = 0
  const codes = ["123456", "654321", "000042", "999999"]
  const deps: EntryDeps = {
    store,
    emailHash: (email) => keyed(email.trim().toLowerCase()),
    codeHash: (emailHash, code) => keyed(`${emailHash}:${code}`),
    shopsOf,
    send: (email, code) => {
      if (options.failSend) {
        return Promise.reject(new Error("smtp down"))
      }
      sent.push({ email, code })
      return Promise.resolve()
    },
    newCode: () => codes[next++ % codes.length] ?? "111111",
  }
  return {
    deps,
    sent,
    shopsOf,
    tick: (ms: number) => {
      clock += ms
    },
  }
}

describe("the app entry code (adr/0094 Ek 2026-12-11 §5)", () => {
  it("makes six random digits", () => {
    for (let i = 0; i < 200; i++) {
      expect(newEntryCode()).toMatch(/^\d{6}$/)
    }
    expect(new Set(Array.from({ length: 50 }, newEntryCode)).size).toBeGreaterThan(40)
  })

  it("mails a code only to an open shop's staff, and reads the same for every address", async () => {
    const t = setup()
    const staff = await requestEntryCode(t.deps, STAFF)
    const stranger = await requestEntryCode(t.deps, STRANGER)
    expect(staff.outcome).toBe("sent")
    expect(stranger).toEqual({ outcome: "no_shop" })
    // The same lookup ran for both: what differs is never awaited by the route
    expect(t.shopsOf).toHaveBeenCalledTimes(2)
    if (staff.outcome === "sent") {
      await expect(staff.delivery).resolves.toBe(true)
    }
    expect(t.sent).toEqual([{ email: STAFF, code: "123456" }])
  })

  it("never lets a failed mail reject: the delivery settles false", async () => {
    const t = setup({ failSend: true })
    const staff = await requestEntryCode(t.deps, STAFF)
    expect(staff.outcome).toBe("sent")
    if (staff.outcome === "sent") {
      await expect(staff.delivery).resolves.toBe(false)
    }
  })

  it("lists the shops for the right code, once", async () => {
    const t = setup()
    await requestEntryCode(t.deps, STAFF)
    // The address is compared as typed in any case
    await expect(verifyEntryCode(t.deps, " sahip@atolye.TEST ", "123456")).resolves.toEqual({
      ok: true,
      shops: [SHOP],
      review: false,
    })
    await expect(verifyEntryCode(t.deps, STAFF, "123456")).resolves.toMatchObject({ ok: false })
  })

  it("answers a wrong, expired, never-sent and another address's code alike", async () => {
    const t = setup()
    await expect(verifyEntryCode(t.deps, STRANGER, "123456")).resolves.toMatchObject({ ok: false })
    await requestEntryCode(t.deps, STAFF)
    await expect(verifyEntryCode(t.deps, STAFF, "000000")).resolves.toMatchObject({ ok: false })
    // Another address's code never opens this one (the hash is bound to the address)
    await expect(verifyEntryCode(t.deps, STRANGER, "123456")).resolves.toMatchObject({ ok: false })
    t.tick(APP_ENTRY_CODE_TTL_MS + 1)
    await expect(verifyEntryCode(t.deps, STAFF, "123456")).resolves.toMatchObject({ ok: false })
  })

  it("holds a code ten minutes", async () => {
    const t = setup()
    await requestEntryCode(t.deps, STAFF)
    t.tick(APP_ENTRY_CODE_TTL_MS - 1)
    await expect(verifyEntryCode(t.deps, STAFF, "123456")).resolves.toMatchObject({ ok: true })
  })

  it("drops a code after five tries, the right one too", async () => {
    const t = setup()
    await requestEntryCode(t.deps, STAFF)
    for (let i = 1; i < APP_ENTRY_CODE_MAX_TRIES; i++) {
      await expect(verifyEntryCode(t.deps, STAFF, "000000")).resolves.toMatchObject({ ok: false })
    }
    // The fifth try is still a try: right, it opens
    await expect(verifyEntryCode(t.deps, STAFF, "123456")).resolves.toMatchObject({ ok: true })
    await requestEntryCode(t.deps, STAFF)
    for (let i = 0; i < APP_ENTRY_CODE_MAX_TRIES; i++) {
      await verifyEntryCode(t.deps, STAFF, "000000")
    }
    // Past five the code is gone: the right one answers like any wrong one
    await expect(verifyEntryCode(t.deps, STAFF, "654321")).resolves.toMatchObject({ ok: false })
  })

  it("tells its own log a miss, a burned code and no code apart (PR #736 review D2)", async () => {
    const t = setup()
    await expect(verifyEntryCode(t.deps, STAFF, "123456")).resolves.toEqual({
      ok: false,
      miss: "none",
    })
    await requestEntryCode(t.deps, STAFF)
    for (let i = 1; i < APP_ENTRY_CODE_MAX_TRIES; i++) {
      await expect(verifyEntryCode(t.deps, STAFF, "000000")).resolves.toEqual({
        ok: false,
        miss: "wrong",
      })
    }
    // Missed on its last try: gone at once, the right one answers "none" after it
    await expect(verifyEntryCode(t.deps, STAFF, "000000")).resolves.toEqual({
      ok: false,
      miss: "burned",
    })
    await expect(verifyEntryCode(t.deps, STAFF, "123456")).resolves.toEqual({
      ok: false,
      miss: "none",
    })
  })

  it("counts tries sent together, each of them", async () => {
    const t = setup()
    await requestEntryCode(t.deps, STAFF)
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => verifyEntryCode(t.deps, STAFF, "000000"))
    )
    expect(answers.every((answer) => !answer.ok)).toBe(true)
    await expect(verifyEntryCode(t.deps, STAFF, "123456")).resolves.toMatchObject({ ok: false })
  })

  it("replaces the code before with a new one, its tries counted afresh", async () => {
    const t = setup()
    await requestEntryCode(t.deps, STAFF)
    await verifyEntryCode(t.deps, STAFF, "000000")
    await requestEntryCode(t.deps, STAFF)
    await expect(verifyEntryCode(t.deps, STAFF, "123456")).resolves.toMatchObject({ ok: false })
    await expect(verifyEntryCode(t.deps, STAFF, "654321")).resolves.toMatchObject({ ok: true })
  })

  // A new code asked for between a try's read and its drop (security review L1, PR #746)
  const askAgainDuringTry = (t: ReturnType<typeof setup>) => {
    const { store } = t.deps
    const take = store.take.bind(store)
    let once = true
    t.deps.store = {
      ...store,
      take: async (emailHash, maxTries) => {
        const taken = await take(emailHash, maxTries)
        if (once) {
          once = false
          await requestEntryCode(t.deps, STAFF)
        }
        return taken
      },
    }
  }

  it("keeps a new code asked for while the last wrong try burns the old one", async () => {
    const t = setup()
    await requestEntryCode(t.deps, STAFF)
    for (let i = 1; i < APP_ENTRY_CODE_MAX_TRIES; i++) {
      await verifyEntryCode(t.deps, STAFF, "000000")
    }
    askAgainDuringTry(t)
    await expect(verifyEntryCode(t.deps, STAFF, "000000")).resolves.toEqual({
      ok: false,
      miss: "burned",
    })
    await expect(verifyEntryCode(t.deps, STAFF, "654321")).resolves.toMatchObject({ ok: true })
  })

  it("keeps a new code asked for while the right one is used up", async () => {
    const t = setup()
    await requestEntryCode(t.deps, STAFF)
    askAgainDuringTry(t)
    await expect(verifyEntryCode(t.deps, STAFF, "123456")).resolves.toMatchObject({ ok: true })
    await expect(verifyEntryCode(t.deps, STAFF, "654321")).resolves.toMatchObject({ ok: true })
  })

  it("keeps only hashes: neither the code nor the address is in the store", async () => {
    const store = createMemoryEntryCodeStore()
    const put = jest.spyOn(store, "put")
    const t = setup()
    await requestEntryCode({ ...t.deps, store }, STAFF)
    const [emailHash, codeHash, ttl] = put.mock.calls[0] ?? []
    expect(emailHash).toMatch(/^[0-9a-f]{64}$/)
    expect(codeHash).toMatch(/^[0-9a-f]{64}$/)
    expect(ttl).toBe(APP_ENTRY_CODE_TTL_MS)
    expect(JSON.stringify(put.mock.calls)).not.toMatch(/123456|atolye\.test/i)
  })
})
