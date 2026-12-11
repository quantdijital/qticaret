import { createHmac } from "node:crypto"
import { APP_ENTRY_CODE_MAX_TRIES, APP_ENTRY_CODE_TTL_MS } from "@qticaret/types/control-plane"
import type { AppEntryShop } from "@qticaret/types/control-plane"
import { createMemoryEntryCodeStore } from "../code-store"
import { requestEntryCode, verifyEntryCode } from "../codes"
import type { EntryDeps } from "../codes"
import { appReviewOf, checkAppReviewEnv, reviewCodeHashFor } from "../review"

// A test key and made-up codes only: the real key is CP_HASH_KEY
const KEY = Buffer.alloc(32, 9)
const keyed = (value: string) => createHmac("sha256", KEY).update(value).digest("hex")
const emailHash = (email: string) => keyed(email.trim().toLowerCase())
const codeHash = (hash: string, code: string) => keyed(`${hash}:${code}`)

const REVIEWER = "inceleme@demo.test"
const STAFF = "sahip@atolye.test"
const STRANGER = "kimse@baska.test"
const FIXED = "314159"
const DEMO: AppEntryShop = { code: "demo", name: "Demo", panel_url: "https://demo.example" }
const SHOP: AppEntryShop = { code: "atolye", name: "Atölye", panel_url: "https://atolye.example" }

/** The gate's rules with App Review on (or off), the way entryDeps wires them. */
function setup(env: { APP_REVIEW_EMAIL?: string; APP_REVIEW_CODE_HASH?: string } | null) {
  const store = createMemoryEntryCodeStore()
  const sent: { email: string; code: string }[] = []
  const review = env === null ? null : appReviewOf(env, emailHash)
  const deps: EntryDeps = {
    store,
    emailHash,
    codeHash,
    shopsOf: (hash) =>
      Promise.resolve(
        hash === emailHash(REVIEWER) ? [DEMO] : hash === emailHash(STAFF) ? [SHOP] : []
      ),
    send: (email, code) => {
      sent.push({ email, code })
      return Promise.resolve()
    },
    newCode: () => "271828",
    reviewCodeHash: (hash) => reviewCodeHashFor(review, hash),
  }
  return { deps, sent, store }
}

const ON = {
  APP_REVIEW_EMAIL: " Inceleme@Demo.TEST ",
  APP_REVIEW_CODE_HASH: codeHash(emailHash(REVIEWER), FIXED),
}

describe("App Review's fixed entry code (adr/0094 Ek 2026-12-11 §8)", () => {
  it("is off, as before, when unset: the reviewer's address gets a mailed code", async () => {
    const t = setup(null)
    expect(appReviewOf({}, emailHash)).toBeNull()
    expect(reviewCodeHashFor(null, emailHash(REVIEWER))).toBeNull()
    const asked = await requestEntryCode(t.deps, REVIEWER)
    expect(asked.outcome).toBe("sent")
    expect(t.sent).toEqual([{ email: REVIEWER, code: "271828" }])
    await expect(verifyEntryCode(t.deps, REVIEWER, FIXED)).resolves.toMatchObject({ ok: false })
  })

  it("wants both variables or neither", () => {
    const issues: string[] = []
    const issue = (path: string, message: string) => issues.push(`${path}: ${message}`)
    checkAppReviewEnv({}, issue)
    checkAppReviewEnv(ON, issue)
    expect(issues).toEqual([])
    checkAppReviewEnv({ APP_REVIEW_EMAIL: REVIEWER }, issue)
    checkAppReviewEnv({ APP_REVIEW_CODE_HASH: ON.APP_REVIEW_CODE_HASH }, issue)
    expect(issues).toEqual([
      "APP_REVIEW_CODE_HASH: is required with APP_REVIEW_EMAIL",
      "APP_REVIEW_EMAIL: is required with APP_REVIEW_CODE_HASH",
    ])
  })

  it("sends the reviewer no e-mail and keeps the fixed code's hash, as a mailed one is kept", async () => {
    const t = setup(ON)
    const put = jest.spyOn(t.store, "put")
    // The address as typed in any case
    await expect(requestEntryCode(t.deps, "INCELEME@demo.test")).resolves.toEqual({
      outcome: "review",
      shops: 1,
    })
    expect(t.sent).toEqual([])
    expect(put).toHaveBeenCalledWith(
      emailHash(REVIEWER),
      ON.APP_REVIEW_CODE_HASH,
      APP_ENTRY_CODE_TTL_MS
    )
    // Neither the code nor the address is kept
    expect(JSON.stringify(put.mock.calls)).not.toMatch(/314159|demo\.test/i)
  })

  it("opens the reviewer's shops with the fixed code only, once per code asked for", async () => {
    const t = setup(ON)
    await requestEntryCode(t.deps, REVIEWER)
    await expect(verifyEntryCode(t.deps, REVIEWER, "271828")).resolves.toEqual({
      ok: false,
      miss: "wrong",
    })
    await expect(verifyEntryCode(t.deps, REVIEWER, FIXED)).resolves.toEqual({
      ok: true,
      shops: [DEMO],
      review: true,
    })
    // Used up as any code: the next sign-in asks again
    await expect(verifyEntryCode(t.deps, REVIEWER, FIXED)).resolves.toEqual({
      ok: false,
      miss: "none",
    })
    await requestEntryCode(t.deps, REVIEWER)
    await expect(verifyEntryCode(t.deps, REVIEWER, FIXED)).resolves.toMatchObject({ ok: true })
  })

  it("never opens before a code is asked for, nor past its ten minutes", async () => {
    let clock = 5_000_000
    const t = setup(ON)
    t.deps.store = createMemoryEntryCodeStore(() => clock)
    await expect(verifyEntryCode(t.deps, REVIEWER, FIXED)).resolves.toEqual({
      ok: false,
      miss: "none",
    })
    await requestEntryCode(t.deps, REVIEWER)
    clock += APP_ENTRY_CODE_TTL_MS + 1
    await expect(verifyEntryCode(t.deps, REVIEWER, FIXED)).resolves.toMatchObject({ ok: false })
  })

  it("counts wrong tries as any code's: five, then the fixed code is gone too", async () => {
    const t = setup(ON)
    await requestEntryCode(t.deps, REVIEWER)
    const misses = []
    for (let i = 0; i < APP_ENTRY_CODE_MAX_TRIES; i++) {
      misses.push(await verifyEntryCode(t.deps, REVIEWER, `00000${String(i)}`))
    }
    expect(misses.map((miss) => (miss.ok ? "ok" : miss.miss))).toEqual([
      "wrong",
      "wrong",
      "wrong",
      "wrong",
      "burned",
    ])
    await expect(verifyEntryCode(t.deps, REVIEWER, FIXED)).resolves.toEqual({
      ok: false,
      miss: "none",
    })
  })

  it("leaves every other address as it was: mailed codes, the fixed one refused", async () => {
    const t = setup(ON)
    expect(reviewCodeHashFor(appReviewOf(ON, emailHash), emailHash(STAFF))).toBeNull()
    const staff = await requestEntryCode(t.deps, STAFF)
    expect(staff.outcome).toBe("sent")
    await expect(requestEntryCode(t.deps, STRANGER)).resolves.toEqual({ outcome: "no_shop" })
    expect(t.sent).toEqual([{ email: STAFF, code: "271828" }])
    // The fixed code is bound to the reviewer's address: it opens nothing else
    await expect(verifyEntryCode(t.deps, STAFF, FIXED)).resolves.toMatchObject({ ok: false })
    await expect(verifyEntryCode(t.deps, STAFF, "271828")).resolves.toEqual({
      ok: true,
      shops: [SHOP],
      review: false,
    })
  })

  it("gives the reviewer no code while no open shop has the address as staff", async () => {
    const t = setup(ON)
    t.deps.shopsOf = () => Promise.resolve([])
    await expect(requestEntryCode(t.deps, REVIEWER)).resolves.toEqual({ outcome: "no_shop" })
    await expect(verifyEntryCode(t.deps, REVIEWER, FIXED)).resolves.toMatchObject({ ok: false })
  })
})
