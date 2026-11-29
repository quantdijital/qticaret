import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { EXCHANGE_RATES_MODULE } from "../../../modules/exchange-rates"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import { cartExportLimit } from "../export-limit"

interface Line {
  quantity: number
  variant: { weight: number | null; product: { weight: number | null } | null } | null
}

interface Cart {
  id: string
  currency_code: string
  sales_channel_id: string
  completed_at?: string | null
  item_total: string
  items: Line[]
}

const CHANNEL = "sc_1"

const line = (quantity: number, own: number | null, product: number | null = null): Line => ({
  quantity,
  variant: { weight: own, product: { weight: product } },
})

const containerWith = (
  cart: Cart | undefined,
  options: {
    warns?: boolean
    unit?: "g" | "kg"
    rates?: Record<string, { forex_buying: string } | null>
  } = {}
) => {
  const graph = jest.fn(({ filters }: { filters: { id: unknown } }) =>
    Promise.resolve({ data: cart && filters.id === cart.id ? [cart] : [] })
  )
  const settings = {
    getSection: jest.fn((name: string) =>
      Promise.resolve(
        name === "international"
          ? { etgb_limit_warning: options.warns ?? true }
          : { weight_unit: options.unit ?? "g" }
      )
    ),
  }
  const stored = options.rates ?? { usd: { forex_buying: "40" }, eur: { forex_buying: "45" } }
  const rates = {
    lastRate: jest.fn((currency: string) => Promise.resolve(stored[currency] ?? null)),
  }
  const resolve = jest.fn((key: string) => {
    if (key === ContainerRegistrationKeys.QUERY) {
      return { graph }
    }
    if (key === PLATFORM_SETTINGS_MODULE) {
      return settings
    }
    if (key === EXCHANGE_RATES_MODULE) {
      return rates
    }
    throw new Error(`unexpected ${key}`)
  })
  return { container: { resolve } as never, rates, settings }
}

const usdCart = (over: Partial<Cart> = {}): Cart => ({
  id: "cart_1",
  currency_code: "usd",
  sales_channel_id: CHANNEL,
  item_total: "100",
  items: [line(1, 500)],
  ...over,
})

/** docs/24 D2-5: GET /store/carts/:id/export-limit's read. */
describe("cartExportLimit", () => {
  it("flags a dollar cart worth over 30.000 € at the stored buying rates", async () => {
    // 45.000 $ × 40 ÷ 45 = 40.000 €
    const { container, rates } = containerWith(usdCart({ item_total: "45000" }))
    await expect(cartExportLimit(container, "cart_1", [CHANNEL])).resolves.toEqual({
      over_value: true,
      over_weight: false,
      exceeded: true,
    })
    expect(rates.lastRate).toHaveBeenCalledWith("usd")
    expect(rates.lastRate).toHaveBeenCalledWith("eur")
  })

  it("weighs a euro cart's value without a rate", async () => {
    const { container, rates } = containerWith(
      usdCart({ currency_code: "eur", item_total: "30000.01" }),
      { rates: {} }
    )
    await expect(cartExportLimit(container, "cart_1", [CHANNEL])).resolves.toMatchObject({
      over_value: true,
    })
    expect(rates.lastRate).not.toHaveBeenCalled()
  })

  it("leaves the value unweighed without a stored euro rate", async () => {
    const { container } = containerWith(usdCart({ item_total: "1000000" }), {
      rates: { usd: { forex_buying: "40" } },
    })
    await expect(cartExportLimit(container, "cart_1", [CHANNEL])).resolves.toMatchObject({
      exceeded: false,
    })
  })

  it("adds the variants' weights, a variant without one taking the product's", async () => {
    // 2 × 200 kg own + 1 × 250 kg from the product = 650 kg; a line with neither adds nothing
    const items = [line(2, 200_000), line(1, null, 250_000), line(4, null, null)]
    const { container } = containerWith(usdCart({ items }))
    await expect(cartExportLimit(container, "cart_1", [CHANNEL])).resolves.toEqual({
      over_value: false,
      over_weight: true,
      exceeded: true,
    })
    const inKilos = containerWith(usdCart({ items: [line(1, 599)] }), { unit: "kg" })
    await expect(cartExportLimit(inKilos.container, "cart_1", [CHANNEL])).resolves.toMatchObject({
      over_weight: false,
    })
  })

  it("weighs nothing with the setting off, or for a lira cart", async () => {
    const big = { item_total: "1000000", items: [line(1, 900_000)] }
    const off = containerWith(usdCart(big), { warns: false })
    await expect(cartExportLimit(off.container, "cart_1", [CHANNEL])).resolves.toMatchObject({
      exceeded: false,
    })
    expect(off.rates.lastRate).not.toHaveBeenCalled()
    const lira = containerWith(usdCart({ ...big, currency_code: "try" }))
    await expect(cartExportLimit(lira.container, "cart_1", [CHANNEL])).resolves.toMatchObject({
      exceeded: false,
    })
    expect(lira.settings.getSection).not.toHaveBeenCalled()
  })

  it("reads another channel's cart as missing and a completed one as missing", async () => {
    const { container } = containerWith(usdCart())
    await expect(cartExportLimit(container, "cart_1", ["sc_other"])).rejects.toMatchObject({
      type: "not_found",
    })
    await expect(cartExportLimit(container, "cart_x", [CHANNEL])).rejects.toMatchObject({
      type: "not_found",
    })
    const done = containerWith(usdCart({ completed_at: "2026-11-30" }))
    await expect(cartExportLimit(done.container, "cart_1", [CHANNEL])).rejects.toMatchObject({
      type: "not_found",
    })
  })
})
