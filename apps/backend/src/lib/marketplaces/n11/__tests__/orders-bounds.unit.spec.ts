import { packagesPageSchema } from "../orders"

const page = (pkg: Record<string, unknown>) => ({
  content: [{ orderNumber: "N-1", lines: [], ...pkg }],
})

describe("N11 order bounds: absurd upstream values are refused, never stored", () => {
  it("accepts an ordinary amount given as text or number", () => {
    expect(packagesPageSchema.safeParse(page({ totalAmount: "1499.90" })).success).toBe(true)
    expect(packagesPageSchema.safeParse(page({ totalAmount: 1499.9 })).success).toBe(true)
  })

  it("refuses an amount so long it would become Infinity", () => {
    const huge = "9".repeat(400)
    expect(packagesPageSchema.safeParse(page({ totalAmount: huge })).success).toBe(false)
  })

  it("refuses an amount over the ceiling", () => {
    expect(packagesPageSchema.safeParse(page({ totalAmount: 1e12 })).success).toBe(false)
  })

  it("refuses a date outside 1970–2100", () => {
    expect(packagesPageSchema.safeParse(page({ orderDate: 9e15 })).success).toBe(false)
    expect(packagesPageSchema.safeParse(page({ lastModifiedDate: -1 })).success).toBe(false)
  })

  it("refuses an absurd line quantity", () => {
    const line = { orderLineId: 1, quantity: 10_000_000 }
    expect(packagesPageSchema.safeParse(page({ lines: [line] })).success).toBe(false)
  })
})
