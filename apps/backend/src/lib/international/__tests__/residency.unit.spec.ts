import {
  RESIDENCY_KEY,
  ResidencyAnswers,
  mustPayInLira,
  residencyIssue,
  residencyOf,
} from "../residency"

const ABROAD = { turkish_citizen: true, resident_in_turkey: false }
const AT_HOME = { turkish_citizen: true, resident_in_turkey: true }
const FOREIGN_RESIDENT = { turkish_citizen: false, resident_in_turkey: true }

describe("the citizenship and residence declaration (docs/24 D1-6)", () => {
  it("keeps the declaration under a server-only key", () => {
    expect(RESIDENCY_KEY.startsWith("qt_")).toBe(true)
  })

  it("asks nothing of a lira cart, nor of one the shop does not ask", () => {
    expect(residencyIssue({ currency: "try", asked: true, declaration: null })).toBeNull()
    expect(residencyIssue({ currency: "usd", asked: false, declaration: AT_HOME })).toBeNull()
  })

  it("stops a foreign-currency cart with no declaration", () => {
    expect(residencyIssue({ currency: "usd", asked: true, declaration: null })).toEqual({
      key: "international.residency_required",
      field: "residency",
    })
  })

  it("sends a Turkish citizen resident in Turkey to lira", () => {
    expect(mustPayInLira(AT_HOME)).toBe(true)
    expect(residencyIssue({ currency: "eur", asked: true, declaration: AT_HOME })).toEqual({
      key: "international.resident_in_lira",
      field: "residency",
    })
  })

  it("lets a citizen living abroad and a foreign resident pay in the cart's currency", () => {
    expect(residencyIssue({ currency: "usd", asked: true, declaration: ABROAD })).toBeNull()
    expect(
      residencyIssue({ currency: "usd", asked: true, declaration: FOREIGN_RESIDENT })
    ).toBeNull()
    expect(
      residencyIssue({
        currency: "usd",
        asked: true,
        declaration: { turkish_citizen: false, resident_in_turkey: false },
      })
    ).toBeNull()
  })

  it("reads the kept declaration and nothing malformed", () => {
    const kept = { ...AT_HOME, declared_at: "2026-11-29T10:00:00.000Z" }
    expect(residencyOf({ [RESIDENCY_KEY]: kept, other: 1 })).toEqual(kept)
    expect(residencyOf({ [RESIDENCY_KEY]: { turkish_citizen: "yes" } })).toBeNull()
    expect(residencyOf({ [RESIDENCY_KEY]: [AT_HOME] })).toBeNull()
    expect(residencyOf(null)).toBeNull()
    expect(residencyOf({})).toBeNull()
  })
})

describe("the declaration's body", () => {
  it("takes both answers as booleans", () => {
    expect(ResidencyAnswers.safeParse(AT_HOME).success).toBe(true)
  })

  it("refuses a missing answer, a string answer and any other field", () => {
    expect(ResidencyAnswers.safeParse({ turkish_citizen: true }).success).toBe(false)
    expect(
      ResidencyAnswers.safeParse({ turkish_citizen: "true", resident_in_turkey: false }).success
    ).toBe(false)
    expect(ResidencyAnswers.safeParse({ ...ABROAD, declared_at: "2020-01-01" }).success).toBe(false)
    expect(ResidencyAnswers.safeParse({ ...ABROAD, metadata: { qt_x: 1 } }).success).toBe(false)
  })
})
