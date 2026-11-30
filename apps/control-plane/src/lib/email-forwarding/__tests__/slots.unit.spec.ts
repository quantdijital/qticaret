import { SlotsFull, createSlots } from "../slots"

const deferred = () => {
  let resolve: () => void = () => undefined
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe("inbound slots (docs/27 M6, review D1)", () => {
  it("runs at most its size at once; the rest wait their turn", async () => {
    const slots = createSlots(2, 5)
    const gates = [deferred(), deferred(), deferred()]
    let peak = 0
    let now = 0
    const runs = gates.map((gate) =>
      slots.run(async () => {
        now += 1
        peak = Math.max(peak, now)
        await gate.promise
        now -= 1
      })
    )
    await Promise.resolve()
    expect(slots.load()).toEqual({ running: 2, waiting: 1 })
    for (const gate of gates) {
      gate.resolve()
    }
    await Promise.all(runs)
    expect(peak).toBe(2)
    expect(slots.load()).toEqual({ running: 0, waiting: 0 })
  })

  it("refuses beyond the waiting line, and frees a slot after a failure", async () => {
    const slots = createSlots(1, 1)
    const gate = deferred()
    const first = slots.run(() => gate.promise)
    const second = slots.run(() => Promise.reject(new Error("boom")))
    await expect(slots.run(() => Promise.resolve(1))).rejects.toBeInstanceOf(SlotsFull)
    gate.resolve()
    await first
    await expect(second).rejects.toThrow("boom")
    expect(slots.load()).toEqual({ running: 0, waiting: 0 })
    expect(await slots.run(() => Promise.resolve(7))).toBe(7)
  })
})
