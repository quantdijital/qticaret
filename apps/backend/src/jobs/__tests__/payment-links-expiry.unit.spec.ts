import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import paymentLinksExpiry, { PAYMENT_LINKS_SWEEP_LOCK, config } from "../payment-links-expiry"
import { sweepPaymentLinks } from "../../workflows/payment-links/retention"
import { settlePaymentLinks } from "../../workflows/payment-links/settle"

jest.mock("../../workflows/payment-links/settle", () => ({ settlePaymentLinks: jest.fn() }))
jest.mock("../../workflows/payment-links/retention", () => ({ sweepPaymentLinks: jest.fn() }))

const settle = jest.mocked(settlePaymentLinks)
const purge = jest.mocked(sweepPaymentLinks)

/** A container whose Locking runs the job, or refuses it as held by another run. */
function containerWith(held: boolean) {
  const execute = jest.fn(
    async (...args: [string, () => Promise<unknown>, { timeout: number }]) => {
      if (held) {
        throw new Error(`Timed-out acquiring lock: ${args[0]}`)
      }
      return await args[1]()
    }
  )
  const container = {
    resolve: (key: string) => {
      if (key !== Modules.LOCKING) {
        throw new Error(`unexpected ${key}`)
      }
      return { execute }
    },
  } as unknown as MedusaContainer
  return { container, execute }
}

describe("payment-links-expiry job", () => {
  beforeEach(() => {
    settle.mockReset().mockResolvedValue(0)
    purge.mockReset().mockResolvedValue({ expired: 0, purged: 0 })
  })

  it("runs on the hour", () => {
    expect(config).toEqual({ name: "payment-links-expiry", schedule: "17 * * * *" })
  })

  it("settles, then expires and purges, under its lock", async () => {
    const { container, execute } = containerWith(false)

    await paymentLinksExpiry(container)

    expect(execute).toHaveBeenCalledWith(PAYMENT_LINKS_SWEEP_LOCK, expect.any(Function), {
      timeout: 1,
    })
    expect(settle).toHaveBeenCalledTimes(1)
    expect(purge).toHaveBeenCalledTimes(1)
  })

  it("leaves the hour to a run that holds the lock", async () => {
    const { container } = containerWith(true)

    await expect(paymentLinksExpiry(container)).resolves.toBeUndefined()

    expect(settle).not.toHaveBeenCalled()
    expect(purge).not.toHaveBeenCalled()
  })

  it("still expires and purges when the settle fails", async () => {
    settle.mockRejectedValue(new Error("db down"))
    const { container } = containerWith(false)

    await paymentLinksExpiry(container)

    expect(purge).toHaveBeenCalledTimes(1)
  })

  it("lets a failure other than a held lock through", async () => {
    purge.mockRejectedValue(new Error("db down"))
    const { container } = containerWith(false)

    await expect(paymentLinksExpiry(container)).rejects.toThrow("db down")
  })
})
