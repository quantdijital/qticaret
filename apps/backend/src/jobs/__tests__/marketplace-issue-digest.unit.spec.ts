import { boundHere } from "../marketplace-issue-digest"

type Gates = Record<string, { state: string; bound_instance: string | null } | null>

const store = (gates: Gates) => ({
  gate: (channel: string) => Promise.resolve(gates[channel] ?? null),
})

describe("the marketplace issue digest's instance check (security review D3 of #640)", () => {
  it("runs where a channel is bound to this instance", async () => {
    const gates = { n11: { state: "active", bound_instance: "here" } }
    expect(await boundHere(store(gates) as never, "here")).toBe(true)
  })

  it("sends nothing from a copy whose channels are bound elsewhere, or none bound", async () => {
    const elsewhere = { trendyol: { state: "active", bound_instance: "original" } }
    expect(await boundHere(store(elsewhere) as never, "copy")).toBe(false)
    expect(await boundHere(store({ trendyol: null }) as never, "copy")).toBe(false)
    expect(
      await boundHere(store({ trendyol: { state: "active", bound_instance: null } }) as never, "x")
    ).toBe(false)
  })
})
