import { QueryClient } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { loadCurrentUser, loadStaff, sessionEnded } from "./session"

const sdkFetch = vi.hoisted(() => vi.fn())
const forgetEnded = vi.hoisted(() => vi.fn(() => Promise.resolve()))

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))
vi.mock("@/features/native/platform", () => ({
  isNativeApp: () => true,
  nativePlatform: () => "android",
}))
vi.mock("@/features/push/app-push", () => ({ forgetEndedAppSession: forgetEnded }))

const refusal = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
const fetchMock = vi.fn<(url: string) => Promise<Response>>()

beforeEach(() => {
  forgetEnded.mockClear()
  sdkFetch.mockReset()
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

// Security review of PR #758, D3: only a 403 that says the session is over drops the push
describe("sessionEnded", () => {
  it("takes a 401 as the end, whatever it says", () => {
    expect(sessionEnded({ status: 401 })).toBe(true)
    expect(sessionEnded({ status: 401, message: "staff_app.session_ended" })).toBe(true)
  })

  it.each([
    ["the app's bearer (the message key)", { status: 403, message: "staff.mfa_required" }],
    ["a cookie session (the code)", { status: 403, code: "staff.no_role", message: "…" }],
  ])("takes a 403 naming the end from %s", (_name, error) => {
    expect(sessionEnded(error)).toBe(true)
  })

  it.each([
    { status: 403, message: "staff.forbidden" },
    { status: 403, code: "errors.csrf_rejected" },
    { status: 403, code: "plan.restricted" },
    { status: 403 },
    { status: 429 },
    { status: 500, message: "staff.mfa_required" },
    null,
  ])("takes no other refusal as the end: %j", (error) => {
    expect(sessionEnded(error)).toBe(false)
  })
})

describe("the guard's reads in the store app", () => {
  it("sign in again on any 403, but keep the push for one that names no end", async () => {
    fetchMock.mockResolvedValue(refusal(403, { message: "errors.users_only" }))
    await expect(loadCurrentUser(client())).resolves.toBeNull()
    sdkFetch.mockRejectedValue(Object.assign(new Error("staff.forbidden"), { status: 403 }))
    await expect(loadStaff(client())).resolves.toBeNull()
    expect(forgetEnded).not.toHaveBeenCalled()
  })

  it("drop the push on a 403 that says 2FA is asked again or the member was removed", async () => {
    fetchMock.mockResolvedValue(refusal(403, { message: "staff.no_role" }))
    await expect(loadCurrentUser(client())).resolves.toBeNull()
    sdkFetch.mockRejectedValue(Object.assign(new Error("staff.mfa_required"), { status: 403 }))
    await expect(loadStaff(client())).resolves.toBeNull()
    expect(forgetEnded).toHaveBeenCalledTimes(2)
  })

  it("drop the push on a 401", async () => {
    fetchMock.mockResolvedValue(refusal(401, { message: "staff_app.session_ended" }))
    await expect(loadCurrentUser(client())).resolves.toBeNull()
    expect(forgetEnded).toHaveBeenCalledTimes(1)
  })
})
