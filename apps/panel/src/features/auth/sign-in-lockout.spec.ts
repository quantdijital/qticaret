import { afterEach, describe, expect, it } from "vitest"
import { i18next } from "@/lib/i18n"
import { lockoutText } from "./sign-in-lockout"

const t = i18next.t.bind(i18next)

describe("lockoutText", () => {
  afterEach(async () => {
    await i18next.changeLanguage("tr")
  })

  it("says how many minutes to wait, rounded up", async () => {
    const locked = { status: 429, code: "staff.sign_in_lockout", retry_after: 290 }

    expect(lockoutText(t, locked)).toBe("Çok fazla hatalı deneme. 5 dakika sonra yeniden deneyin.")
    await i18next.changeLanguage("en")
    expect(lockoutText(t, { ...locked, retry_after: 40 })).toBe(
      "Too many failed attempts. Try again in 1 minute."
    )
  })

  it("leaves any other failure to the page", () => {
    expect(lockoutText(t, { status: 429, code: "errors.too_many_requests" })).toBeNull()
    expect(lockoutText(t, null)).toBeNull()
  })
})
