import { planAllowanceFit } from "../allowance"
import type { FitRow } from "../allowance"

const at = (minute: number) => new Date(Date.UTC(2026, 10, 1, 0, minute))
const box = (
  id: string,
  minute: number,
  status: FitRow["status"] = "active",
  reason: FitRow["suspended_reason"] = null
): FitRow => ({ id, status, suspended_reason: reason, created_at: at(minute) })

describe("planAllowanceFit (docs/27 M7 kalan 7)", () => {
  it("does nothing within the allowance", () => {
    expect(planAllowanceFit([box("a", 1), box("b", 2)], 2, true)).toEqual([])
  })

  it("suspends the newest past it, whatever order the rows come in", () => {
    expect(planAllowanceFit([box("c", 3), box("a", 1), box("b", 2)], 1, true)).toEqual([
      { kind: "suspend", id: "b" },
      { kind: "suspend", id: "c" },
    ])
  })

  it("counts a mailbox being made and a leftover first (they cannot be stopped)", () => {
    const rows = [box("a", 1), box("b", 2), box("making", 3, "creating"), box("x", 0, "orphan")]
    expect(planAllowanceFit(rows, 3, true)).toEqual([{ kind: "suspend", id: "b" }])
  })

  it("opens the oldest past ones again as the allowance grows", () => {
    const rows = [
      box("a", 1),
      box("b", 2, "suspended", "over_quota"),
      box("c", 3, "suspended", "over_quota"),
    ]
    expect(planAllowanceFit(rows, 2, true)).toEqual([{ kind: "open", id: "b" }])
  })

  it("holds one within the allowance for the shop while it is not served", () => {
    const rows = [box("a", 1, "suspended", "over_quota")]
    expect(planAllowanceFit(rows, 1, false)).toEqual([
      { kind: "relabel", id: "a", reason: "tenant" },
    ])
  })

  it("relabels the shop's suspension past it; leaves staff's as it is", () => {
    const rows = [
      box("a", 1, "suspended", "tenant"),
      box("b", 2, "suspended", "tenant"),
      box("s", 3, "suspended", "staff"),
    ]
    expect(planAllowanceFit(rows, 1, false)).toEqual([
      { kind: "relabel", id: "b", reason: "over_quota" },
    ])
  })

  it("an allowance of nothing stops every mailbox", () => {
    expect(planAllowanceFit([box("a", 1), box("b", 2)], 0, true)).toEqual([
      { kind: "suspend", id: "a" },
      { kind: "suspend", id: "b" },
    ])
  })
})
