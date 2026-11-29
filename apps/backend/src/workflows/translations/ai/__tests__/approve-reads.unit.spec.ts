import { changedSince } from "../approve-reads"

/** Security review of #537: a suggestion older than a person's write is stale. */
describe("changedSince", () => {
  const made = new Date("2026-11-29T10:00:00.000Z")

  it("is stale only for a write after the suggestion", () => {
    expect(changedSince(made, new Date("2026-11-29T10:00:00.001Z"))).toBe(true)
    expect(changedSince(made, "2026-11-29T11:00:00.000Z")).toBe(true)
    expect(changedSince(made, made)).toBe(false)
    expect(changedSince(made, "2026-11-29T09:59:59.999Z")).toBe(false)
  })

  it("is not stale when nothing was written", () => {
    expect(changedSince(made, null)).toBe(false)
    expect(changedSince(made, undefined)).toBe(false)
  })
})
