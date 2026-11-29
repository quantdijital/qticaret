import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { RESIDENCY_KEY } from "../../../lib/international/residency"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import {
  assertCartResidency,
  cartResidencyView,
  declareResidency,
  writeResidency,
} from "../residency"

interface Cart {
  id: string
  currency_code: string
  sales_channel_id: string
  completed_at?: string | null
  metadata?: Record<string, unknown> | null
  items: { product_id: string; metadata?: Record<string, unknown> | null }[]
}

const CHANNEL = "sc_1"
const AT_HOME = { turkish_citizen: true, resident_in_turkey: true, declared_at: "2026-11-29" }

const containerWith = (
  cart: Cart | undefined,
  options: { booking?: boolean; asks?: boolean; kinds?: Record<string, string> } = {}
) => {
  const kinds = options.kinds ?? { prod_service: "service", prod_knife: "physical" }
  const graph = jest.fn(({ entity, filters }: { entity: string; filters: { id: unknown } }) => {
    if (entity === "cart") {
      return Promise.resolve({ data: cart && filters.id === cart.id ? [cart] : [] })
    }
    const ids = filters.id as string[]
    return Promise.resolve({
      data: ids.map((id) => ({ id, product_extension: { kind: kinds[id] ?? "physical" } })),
    })
  })
  const settings = {
    isFeatureEnabled: jest.fn(() => Promise.resolve(options.booking ?? true)),
    getSection: jest.fn(() => Promise.resolve({ residency_declaration: options.asks ?? true })),
  }
  const resolve = jest.fn((key: string) => {
    if (key === ContainerRegistrationKeys.QUERY) {
      return { graph }
    }
    if (key === PLATFORM_SETTINGS_MODULE) {
      return settings
    }
    throw new Error(`unexpected ${key}`)
  })
  return { resolve } as never
}

const usdCart = (over: Partial<Cart> = {}): Cart => ({
  id: "cart_1",
  currency_code: "usd",
  sales_channel_id: CHANNEL,
  metadata: null,
  items: [{ product_id: "prod_service" }],
  ...over,
})

const refusal = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    const { safeMessage, message } = error as { safeMessage?: string; message?: string }
    return safeMessage ?? message
  }
  return null
}

describe("the declaration at the international checkout (docs/24 D1-6)", () => {
  it("stops a dollar cart with a service line and no declaration", async () => {
    expect(await refusal(assertCartResidency(containerWith(usdCart()), "cart_1"))).toBe(
      "international.residency_required"
    )
  })

  it("stops a resident Turkish citizen's dollar cart, and lets one living abroad through", async () => {
    const home = usdCart({ metadata: { [RESIDENCY_KEY]: AT_HOME } })
    expect(await refusal(assertCartResidency(containerWith(home), "cart_1"))).toBe(
      "international.resident_in_lira"
    )
    const abroad = usdCart({
      metadata: { [RESIDENCY_KEY]: { ...AT_HOME, resident_in_turkey: false } },
    })
    expect(await refusal(assertCartResidency(containerWith(abroad), "cart_1"))).toBeNull()
  })

  it("counts a dated line as a service whatever its product reads", async () => {
    const dated = usdCart({
      items: [
        {
          product_id: "prod_knife",
          metadata: { qt_booking: { hold_id: "h", slot_id: "s", starts_at: "x", pax: 1 } },
        },
      ],
    })
    expect(await refusal(assertCartResidency(containerWith(dated), "cart_1"))).toBe(
      "international.residency_required"
    )
  })

  it("asks nothing of a lira cart, a cart of goods, or with the setting or dated selling off", async () => {
    const cases = [
      containerWith(usdCart({ currency_code: "try" })),
      containerWith(usdCart({ items: [{ product_id: "prod_knife" }] })),
      containerWith(usdCart(), { asks: false }),
      containerWith(usdCart(), { booking: false }),
    ]
    for (const container of cases) {
      expect(await refusal(assertCartResidency(container, "cart_1"))).toBeNull()
    }
  })
})

describe("the declaration's store route", () => {
  it("reads whether the cart asks, and what the answers mean", async () => {
    expect(await cartResidencyView(containerWith(usdCart()), "cart_1", [CHANNEL])).toEqual({
      asked: true,
      declaration: null,
      lira_required: false,
    })
    const home = usdCart({ metadata: { [RESIDENCY_KEY]: AT_HOME } })
    expect(await cartResidencyView(containerWith(home), "cart_1", [CHANNEL])).toEqual({
      asked: true,
      declaration: { turkish_citizen: true, resident_in_turkey: true },
      lira_required: true,
    })
  })

  it("hides another storefront's cart and refuses a completed one", async () => {
    expect(await refusal(cartResidencyView(containerWith(usdCart()), "cart_1", ["sc_2"]))).toBe(
      "cart.unknown"
    )
    const done = usdCart({ completed_at: "2026-11-29" })
    expect(await refusal(cartResidencyView(containerWith(done), "cart_1", [CHANNEL]))).toBe(
      "cart.completed"
    )
  })

  it("refuses a declaration the cart does not ask", async () => {
    const lira = containerWith(usdCart({ currency_code: "try" }))
    const answers = { turkish_citizen: true, resident_in_turkey: true }
    expect(await refusal(declareResidency(lira, "cart_1", [CHANNEL], answers))).toBe(
      "international.residency_not_asked"
    )
  })
})

describe("the declaration's write under the cart lock", () => {
  const cartsWith = (row: { completed_at?: string | null } | undefined) => {
    const carts = {
      listCarts: jest.fn(() =>
        Promise.resolve(row ? [{ id: "cart_1", metadata: { qt_note: "x" }, ...row }] : [])
      ),
      updateCarts: jest.fn(() => Promise.resolve()),
    }
    return { carts, container: { resolve: jest.fn(() => carts) } as never }
  }
  const input = { cart_id: "cart_1", record: AT_HOME }

  it("refuses a cart completed since the route's check, and writes nothing", async () => {
    const { carts, container } = cartsWith({ completed_at: "2026-11-29" })
    expect(await refusal(writeResidency(container, input))).toBe("cart.completed")
    expect(carts.updateCarts).not.toHaveBeenCalled()
  })

  it("keeps the cart's other metadata beside the record on an open cart", async () => {
    const { carts, container } = cartsWith({ completed_at: null })
    expect(await writeResidency(container, input)).toEqual({
      cart_id: "cart_1",
      before: { qt_note: "x" },
    })
    expect(carts.updateCarts).toHaveBeenCalledWith("cart_1", {
      metadata: { qt_note: "x", [RESIDENCY_KEY]: AT_HOME },
    })
  })

  it("writes nothing on a missing cart", async () => {
    const { carts, container } = cartsWith(undefined)
    expect(await writeResidency(container, input)).toBeNull()
    expect(carts.updateCarts).not.toHaveBeenCalled()
  })
})
