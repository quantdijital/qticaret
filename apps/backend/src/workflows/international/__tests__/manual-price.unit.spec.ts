import { manualDrift } from "../manual-price-apply"

/** Security review of PR #564, L1: a hand-set price changed while a run wrote its pages. */
describe("manualDrift", () => {
  it("finds nothing when the table holds what the run read", () => {
    expect(manualDrift(new Map([["a", 19.99]]), new Map([["a", 19.99]]))).toEqual([])
  })

  it("finds a price changed, cleared or set while the run went on", () => {
    expect(
      manualDrift(
        new Map<string, number | null>([
          ["changed", 10],
          ["cleared", 12],
          ["same", 5],
        ]),
        new Map([
          ["changed", 11],
          ["same", 5],
          ["added", 9],
        ])
      )
    ).toEqual([
      { variant_id: "changed", manual: 11 },
      { variant_id: "cleared", manual: null },
      { variant_id: "added", manual: 9 },
    ])
  })
})
