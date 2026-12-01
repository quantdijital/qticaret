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
// A key here is its claims, written as JSON: `{"actor_id":"cus_1"}`
const session = vi.hoisted(() => ({
  claimsOf: vi.fn((token: string) => JSON.parse(token) as { actor_id?: string }),
  endSession: vi.fn(),
  forgetPending: vi.fn(),
  pendingToken: vi.fn(),
  rememberInvite: vi.fn(),
  rememberPending: vi.fn(),
  startSession: vi.fn(),
  takeInvite: vi.fn(),
}))
vi.mock("@/lib/account/session", () => session)
vi.mock("@/lib/cart/cookie", () => ({ cartIdFromCookie: vi.fn(), forgetCart: vi.fn() }))
vi.mock("@/lib/store-api/server", () => ({ storeCall: vi.fn() }))

const { loginAction, verifyAction } = await import("../account")

const INITIAL = { ok: false, error: null, challenge: null }
const ACTORLESS = JSON.stringify({ actor_id: "" })
const NAMED = JSON.stringify({ actor_id: "cus_1" })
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
 * A confirmed login with no customer behind it (a staff member's own
 * address, a sign-up cut off before its account): the sign-in opens the
 * account, or says why it cannot; it never returns to the form in silence.
 */
describe("signing in with a login that has no customer", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("opens the account with the login's key and signs in with the refreshed one", async () => {
    auth.login.mockResolvedValue({ kind: "signed_in", token: ACTORLESS })
    auth.createCustomer.mockResolvedValue({ customer: { id: "cus_1" } })
    auth.refreshToken.mockResolvedValue(NAMED)

    await expect(redirected(loginAction(INITIAL, formOf(LOGIN)))).resolves.toBe("/hesap")
    // Nothing from the form: the e-mail is the login's (the backend's middleware)
    expect(auth.createCustomer).toHaveBeenCalledWith(ACTORLESS, {})
    expect(auth.refreshToken).toHaveBeenCalledWith(ACTORLESS)
    expect(session.startSession).toHaveBeenCalledWith(NAMED)
    expect(session.startSession).not.toHaveBeenCalledWith(ACTORLESS)
  })

  it("leaves a login that names its customer as it is", async () => {
    auth.login.mockResolvedValue({ kind: "signed_in", token: NAMED })

    await expect(redirected(loginAction(INITIAL, formOf(LOGIN)))).resolves.toBe("/hesap")
    expect(auth.createCustomer).not.toHaveBeenCalled()
    expect(session.startSession).toHaveBeenCalledWith(NAMED)
  })

  it("says so when the account cannot be opened, and starts no session", async () => {
    auth.login.mockResolvedValue({ kind: "signed_in", token: ACTORLESS })
    auth.createCustomer.mockRejectedValue(
      new StoreApiError(400, "Key customer_id already exists in app metadata", null)
    )

    await expect(loginAction(INITIAL, formOf(LOGIN))).resolves.toEqual({
      ok: false,
      error: "account.account_unavailable",
      challenge: null,
    })
    expect(session.startSession).not.toHaveBeenCalled()
  })

  it("says so when the refreshed key still names no customer", async () => {
    auth.login.mockResolvedValue({ kind: "signed_in", token: ACTORLESS })
    auth.createCustomer.mockResolvedValue({ customer: { id: "cus_1" } })
    auth.refreshToken.mockResolvedValue(ACTORLESS)

    await expect(loginAction(INITIAL, formOf(LOGIN))).resolves.toMatchObject({
      error: "account.account_unavailable",
    })
    expect(session.startSession).not.toHaveBeenCalled()
  })

  it("keeps a refusal the shopper can act on (a blocked address)", async () => {
    auth.login.mockResolvedValue({ kind: "signed_in", token: ACTORLESS })
    auth.createCustomer.mockRejectedValue(new StoreApiError(403, "fraud.refused", null))

    await expect(loginAction(INITIAL, formOf(LOGIN))).resolves.toMatchObject({
      error: "fraud.refused",
    })
  })

  it("opens nothing for a login whose second step (a staff member's 2FA) is pending", async () => {
    const pending = JSON.stringify({
      actor_id: "",
      mfa_enabled: true,
      mfa_challenge_completed_at: null,
    })
    auth.login.mockResolvedValue({ kind: "signed_in", token: pending })

    await expect(loginAction(INITIAL, formOf(LOGIN))).resolves.toMatchObject({
      error: "account.mfa_unsupported",
    })
    expect(auth.createCustomer).not.toHaveBeenCalled()
    expect(session.startSession).not.toHaveBeenCalled()
  })

  it("opens the account once the code confirms the address, and signs in", async () => {
    session.pendingToken.mockResolvedValue("pending")
    auth.confirmVerification.mockResolvedValue({ verified_at: "2026-12-01" })
    // The confirmed login's key: it names no customer
    auth.refreshToken.mockResolvedValueOnce(ACTORLESS).mockResolvedValueOnce(NAMED)
    auth.createCustomer.mockResolvedValue({ customer: { id: "cus_1" } })

    await expect(redirected(verifyAction(INITIAL, formOf({ code: "abcdefghij12" })))).resolves.toBe(
      "/hesap?hosgeldin=1"
    )
    expect(auth.createCustomer).toHaveBeenCalledWith(ACTORLESS, {})
    expect(session.startSession).toHaveBeenCalledWith(NAMED)
  })

  it("after the code, a login that cannot have an account is told so, not sent to sign in", async () => {
    session.pendingToken.mockResolvedValue("pending")
    auth.confirmVerification.mockResolvedValue({ verified_at: "2026-12-01" })
    auth.refreshToken.mockResolvedValue(ACTORLESS)
    auth.createCustomer.mockRejectedValue(new StoreApiError(400, "exists", null))

    await expect(verifyAction(INITIAL, formOf({ code: "abcdefghij12" }))).resolves.toMatchObject({
      error: "account.account_unavailable",
    })
    expect(session.forgetPending).toHaveBeenCalled()
    expect(redirect).not.toHaveBeenCalled()
  })
})
