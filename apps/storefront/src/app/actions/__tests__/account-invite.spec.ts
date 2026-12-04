import { beforeEach, describe, expect, it, vi } from "vitest"
import { StoreApiError } from "@/lib/store-api/errors"

const auth = vi.hoisted(() => ({
  claimCart: vi.fn(),
  claimMigration: vi.fn(),
  confirmVerification: vi.fn(),
  createCustomer: vi.fn(),
  login: vi.fn(),
  refreshToken: vi.fn(),
  registerIdentity: vi.fn(),
  requestPasswordReset: vi.fn(),
  requestVerification: vi.fn(),
  resetPassword: vi.fn(),
}))
const redirect = vi.hoisted(() =>
  vi.fn((to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { to })
  })
)
vi.mock("@/lib/account/auth", () => auth)
vi.mock("next/navigation", () => ({ redirect }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
// The invite cookie as the session module keeps it: remembered, then taken once
const session = vi.hoisted(() => {
  let invite: string | null = null
  return {
    claimsOf: vi.fn((token: string) => JSON.parse(token) as { actor_id?: string }),
    endSession: vi.fn(),
    forgetPending: vi.fn(),
    pendingToken: vi.fn(),
    rememberInvite: vi.fn((key: string) => {
      invite = key
      return Promise.resolve()
    }),
    rememberPending: vi.fn(),
    sessionToken: vi.fn(),
    startSession: vi.fn(),
    takeInvite: vi.fn(() => {
      const kept = invite
      invite = null
      return Promise.resolve(kept)
    }),
  }
})
vi.mock("@/lib/account/session", () => session)
vi.mock("@/lib/cart/cookie", () => ({ cartIdFromCookie: vi.fn(), forgetCart: vi.fn() }))
vi.mock("@/lib/store-api/server", () => ({ storeCall: vi.fn() }))

const { loginAction } = await import("../account")
const { claimInviteAction } = await import("../invite")

const INITIAL = { ok: false, error: null, challenge: null }
const NAMED = JSON.stringify({ actor_id: "cus_1" })
// A made-up invite in the backend's shape (moved record . expiry . signature), built here
const INVITE = ["cus_ornek", "1801576534249", "ab".repeat(32)].join(".")
const formOf = (fields: Record<string, string>) => {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) {
    form.set(name, value)
  }
  return form
}
const redirected = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => (error as { to?: string }).to ?? error
  )
const LOGIN = { email: "ayse@example.com", password: "uzun-bir-sifre" }

/**
 * A moved customer who has an account here already (F14 G6, PR #710
 * security review M2): the invite's sign-in link brings the key; the old
 * shop's records come over with the sign-in, or at once when signed in.
 */
describe("a migration invite on the sign-in page", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    // Nothing left over from another test
    await session.takeInvite()
  })

  it("keeps the key with the sign-in and claims with the new session", async () => {
    auth.login.mockResolvedValue({ kind: "signed_in", token: NAMED })
    auth.claimMigration.mockResolvedValue({ claimed: { orders: 1 } })

    await expect(
      redirected(loginAction(INITIAL, formOf({ ...LOGIN, davet: INVITE })))
    ).resolves.toBe("/hesap?davet=tasindi")
    expect(session.rememberInvite).toHaveBeenCalledWith(INVITE)
    expect(auth.claimMigration).toHaveBeenCalledWith(INVITE, NAMED)
  })

  it("says on the account page when the key took nothing (used, expired, another's)", async () => {
    auth.login.mockResolvedValue({ kind: "signed_in", token: NAMED })
    auth.claimMigration.mockRejectedValue(new StoreApiError(409, "migration.claim_used", null))

    await expect(
      redirected(loginAction(INITIAL, formOf({ ...LOGIN, davet: INVITE })))
    ).resolves.toBe("/hesap?davet=olmadi")
  })

  it("keeps the key until the code confirms an unverified address", async () => {
    auth.login.mockResolvedValue({ kind: "verify", token: NAMED })

    await expect(
      redirected(loginAction(INITIAL, formOf({ ...LOGIN, davet: INVITE })))
    ).resolves.toBe("/hesap/dogrula?gonderildi=1")
    expect(session.rememberInvite).toHaveBeenCalledWith(INVITE)
    expect(auth.claimMigration).not.toHaveBeenCalled()
  })

  it("ignores what is not a key, and signs in as ever", async () => {
    auth.login.mockResolvedValue({ kind: "signed_in", token: NAMED })

    for (const davet of ["<script>", "a b", "x".repeat(201), ""]) {
      await expect(redirected(loginAction(INITIAL, formOf({ ...LOGIN, davet })))).resolves.toBe(
        "/hesap"
      )
    }
    expect(session.rememberInvite).not.toHaveBeenCalled()
    expect(auth.claimMigration).not.toHaveBeenCalled()
  })

  it("keeps nothing when the sign-in is refused", async () => {
    auth.login.mockRejectedValue(new StoreApiError(401, "Invalid email or password", null))

    await expect(loginAction(INITIAL, formOf({ ...LOGIN, davet: INVITE }))).resolves.toMatchObject({
      ok: false,
    })
    expect(session.rememberInvite).not.toHaveBeenCalled()
  })
})

describe("a migration invite opened while signed in", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("claims at once with the session and says so on the account page", async () => {
    session.sessionToken.mockResolvedValue(NAMED)
    auth.claimMigration.mockResolvedValue({ claimed: { orders: 1 } })

    await expect(redirected(claimInviteAction(INVITE))).resolves.toBe("/hesap?davet=tasindi")
    expect(auth.claimMigration).toHaveBeenCalledWith(INVITE, NAMED)
  })

  it("says it did not work when the backend refuses the key", async () => {
    session.sessionToken.mockResolvedValue(NAMED)
    auth.claimMigration.mockRejectedValue(new StoreApiError(400, "migration.claim_not_yours", null))

    await expect(redirected(claimInviteAction(INVITE))).resolves.toBe("/hesap?davet=olmadi")
  })

  it("claims nothing for what is not a key, or without a session", async () => {
    session.sessionToken.mockResolvedValue(NAMED)
    await expect(redirected(claimInviteAction("../hesap?x=1"))).resolves.toBe("/hesap")
    session.sessionToken.mockResolvedValue(null)
    await expect(redirected(claimInviteAction(INVITE))).resolves.toBe("/hesap")
    expect(auth.claimMigration).not.toHaveBeenCalled()
  })
})
