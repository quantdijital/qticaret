import { describe, expect, it } from "vitest"
import { ApiError } from "@/lib/api"
import { i18next } from "@/lib/i18n"
import { lockoutText } from "./sign-in-lockout"

describe("lockoutText", () => {
  it("says how many minutes to wait, rounded up, from Retry-After", () => {
    const locked = new ApiError(429, "cp.sign_in_lockout", "too_many_requests", 1790)

    expect(lockoutText(i18next.getFixedT("tr"), locked)).toBe(
      "Çok fazla hatalı deneme. 30 dakika sonra yeniden deneyin."
    )
    expect(
      lockoutText(
        i18next.getFixedT("en"),
        new ApiError(429, "cp.sign_in_lockout", "too_many_requests", 20)
      )
    ).toBe("Too many failed attempts. Try again in 1 minute.")
  })

  it("leaves any other failure to the page", () => {
    const t = i18next.getFixedT("tr")

    expect(lockoutText(t, new ApiError(429, "errors.too_many_requests", null, 60))).toBeNull()
    expect(lockoutText(t, new Error("offline"))).toBeNull()
  })
})
