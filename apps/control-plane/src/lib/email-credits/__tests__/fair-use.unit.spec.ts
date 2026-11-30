import { EMAIL_TRANSACTIONAL_FAIR_USE } from "@qticaret/types/control-plane"
import { fairUseCheckDue, warnFairUse } from "../fair-use"

const NOW = new Date("2026-11-30T06:05:00Z")

function containerWith(shops: { tenantId: string; count: number }[]) {
  const shopsPastStreamSince = jest.fn().mockResolvedValue(shops)
  return { container: { resolve: () => ({ shopsPastStreamSince }) }, shopsPastStreamSince }
}

describe("the transactional fair-use warning (security review B2)", () => {
  it("runs once a day: in the job's 06:00 UTC run only", () => {
    expect(fairUseCheckDue(new Date("2026-11-30T06:00:00Z"))).toBe(true)
    expect(fairUseCheckDue(new Date("2026-11-30T06:09:59Z"))).toBe(true)
    expect(fairUseCheckDue(new Date("2026-11-30T06:10:00Z"))).toBe(false)
    expect(fairUseCheckDue(new Date("2026-11-30T05:59:59Z"))).toBe(false)
  })

  it("names the shops past the line this month, ids and counts only", async () => {
    const { container, shopsPastStreamSince } = containerWith([
      { tenantId: "ten_big", count: EMAIL_TRANSACTIONAL_FAIR_USE + 500 },
    ])
    const warned: [string, Record<string, unknown>][] = []
    const count = await warnFairUse(container as never, NOW, (event, fields) =>
      warned.push([event, fields])
    )
    expect(count).toBe(1)
    expect(shopsPastStreamSince).toHaveBeenCalledWith({
      stream: "transactional",
      // The Istanbul month's first instant (00:00 at UTC+3), not a UTC day
      since: new Date("2026-10-31T21:00:00Z"),
      limit: EMAIL_TRANSACTIONAL_FAIR_USE,
      take: 50,
    })
    expect(warned).toEqual([
      [
        "cp.email_fair_use_passed",
        {
          fair_use: EMAIL_TRANSACTIONAL_FAIR_USE,
          shops: [{ tenant_id: "ten_big", count: EMAIL_TRANSACTIONAL_FAIR_USE + 500 }],
        },
      ],
    ])
  })

  it("says nothing when no shop passed it", async () => {
    const { container } = containerWith([])
    const warn = jest.fn()
    expect(await warnFairUse(container as never, NOW, warn)).toBe(0)
    expect(warn).not.toHaveBeenCalled()
  })
})
