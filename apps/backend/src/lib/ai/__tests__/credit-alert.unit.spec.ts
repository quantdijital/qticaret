import { creditLevelOf, creditsLeft, lowCreditThreshold } from "../credit-alert"

describe("lowCreditThreshold: the larger of 20% of the grant and 50, or the owner's own", () => {
  it("takes 20% of a large grant, rounded up", () => {
    expect(lowCreditThreshold(1000, null)).toBe(200)
    expect(lowCreditThreshold(1001, null)).toBe(201)
  })

  it("keeps 50 for a small grant, no grant, or one the control plane did not send", () => {
    expect(lowCreditThreshold(100, null)).toBe(50)
    expect(lowCreditThreshold(0, null)).toBe(50)
    expect(lowCreditThreshold(undefined, undefined)).toBe(50)
  })

  it("prefers the owner's own number", () => {
    expect(lowCreditThreshold(1000, 30)).toBe(30)
    expect(lowCreditThreshold(100, 500)).toBe(500)
  })
})

describe("creditLevelOf", () => {
  it("is empty at none, low under the line, ok at it and above", () => {
    expect(creditLevelOf(0, 50)).toBe("empty")
    expect(creditLevelOf(1, 50)).toBe("low")
    expect(creditLevelOf(49, 50)).toBe("low")
    expect(creditLevelOf(50, 50)).toBe("ok")
  })

  it("counts the month's grant and the bought credits together", () => {
    const wallet = {
      plan: { remaining: 10, renews_on: "2027-01-01", granted: 500 },
      purchased: { remaining: 95 },
    }
    expect(creditsLeft(wallet)).toBe(105)
    expect(creditLevelOf(creditsLeft(wallet), lowCreditThreshold(500, null))).toBe("ok")
  })
})
