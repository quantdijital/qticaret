import { ProviderError } from "../../errors"
import {
  AUTH_FAILING_FOR_MS,
  authTriggerOf,
  issueCodeOf,
  issueEmailTiming,
  issueGroupKey,
  issueOf,
  nextAuthStreak,
} from "../issues"

const failure = (providerCode: string, providerMessage?: string) =>
  new ProviderError({
    provider: "trendyol",
    providerCode,
    retryable: false,
    ...(providerMessage ? { providerMessage } : {}),
  })

describe("marketplace issues (pazaryeri-standardi §2, §3)", () => {
  it.each([
    ["http_401", "auth"],
    ["http_403", "forbidden"],
    ["http_404", "not_found"],
    ["http_429", "rate_limited"],
    ["rate_limited", "rate_limited"],
    ["timeout", "unavailable"],
    ["circuit_open", "unavailable"],
    ["http_502", "unavailable"],
    ["invalid_response", "invalid_response"],
    ["error_ProductCategoryNotFound", "rejected"],
    ["http_400", "rejected"],
    ["something_else", "unknown"],
  ])("reads %s as %s", (code, expected) => {
    expect(issueCodeOf(failure(code))).toBe(expected)
  })

  it("keeps the marketplace's code and sentence as they came, and says what may pass later", () => {
    const issue = issueOf(failure("error_ImageSize", "Görsel en az 1200 piksel olmalı."))
    expect(issue).toEqual({
      code: "rejected",
      transient: false,
      remoteCode: "ImageSize",
      text: "Görsel en az 1200 piksel olmalı.",
      severity: "error",
    })
    expect(issueOf(failure("http_503")).transient).toBe(true)
    expect(issueOf(new Error("boom"))).toMatchObject({ code: "unknown", text: "" })
  })

  it("groups a channel's kind by the hour", () => {
    const at = (iso: string) => new Date(iso)
    const key = (iso: string) => issueGroupKey("trendyol", "default", "listing_rejected", at(iso))

    expect(key("2026-12-01T10:05:00Z")).toBe(key("2026-12-01T10:59:59Z"))
    expect(key("2026-12-01T10:59:59Z")).not.toBe(key("2026-12-01T11:00:00Z"))
    expect(key("2026-12-01T10:05:00Z")).not.toBe(
      issueGroupKey("n11", "default", "listing_rejected", at("2026-12-01T10:05:00Z"))
    )
    expect(key("2026-12-01T10:05:00Z")).not.toBe(
      issueGroupKey("trendyol", "default", "stock_price_failed", at("2026-12-01T10:05:00Z"))
    )
  })

  it("e-mails by the shop's choice, an order that did not come in at once unless off", () => {
    expect(issueEmailTiming("instant", "listing_rejected")).toBe("now")
    expect(issueEmailTiming("daily", "listing_rejected")).toBe("digest")
    expect(issueEmailTiming("daily", "order_import_failed")).toBe("now")
    expect(issueEmailTiming("off", "order_import_failed")).toBe("never")
    expect(issueEmailTiming("off", "listing_rejected")).toBe("never")
  })

  describe("the 401/403 threshold (review #13)", () => {
    const start = new Date("2026-12-01T10:00:00Z")
    const after = (ms: number) => new Date(start.getTime() + ms)

    it("never suspends on one refusal, nor on five within fifteen minutes", () => {
      let streak = { failures: 0, since: null as Date | null }
      for (let call = 0; call < 5; call += 1) {
        const next = nextAuthStreak(streak, after(call * 60_000))
        expect(next.suspend).toBe(false)
        streak = next.streak
      }
      expect(streak).toEqual({ failures: 5, since: start })
    })

    it("suspends at the fifth in a row once the first is fifteen minutes old", () => {
      const four = { failures: 4, since: start }
      expect(nextAuthStreak(four, after(AUTH_FAILING_FOR_MS)).suspend).toBe(true)
      expect(
        nextAuthStreak({ failures: 9, since: start }, after(AUTH_FAILING_FOR_MS - 1)).suspend
      ).toBe(false)
    })

    it("counts only a refused key or access, each as its own alert", () => {
      expect(authTriggerOf("auth")).toBe("credentials_invalid")
      expect(authTriggerOf("forbidden")).toBe("access_forbidden")
      expect(authTriggerOf("unavailable")).toBeNull()
    })
  })
})
