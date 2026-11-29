import ExchangeRatesModuleService from "../service"

const run = { id: "exrun_1", currency_code: "usd" }
const lock = { id: "exlock_1", cart_id: "cart_1", run_id: "exrun_1", currency_code: "usd" }

// Medusa's dbErrorMapper text for a unique index hit in the service layer
const duplicate = () => new Error("Cart rate lock with cart_id: cart_1, already exists.")

// eslint-disable-next-line @typescript-eslint/unbound-method -- called with a stand-in `this`
const lockCart = ExchangeRatesModuleService.prototype.lockCart

describe("lockCart racing another request (security review L2)", () => {
  it("reads the other request's lock when its own insert hits the unique cart id", async () => {
    const writeLock_ = jest
      .fn()
      .mockRejectedValueOnce(duplicate())
      .mockResolvedValueOnce({ lock, written: false })
    const result = await lockCart.call({ writeLock_ } as never, "cart_1", run, new Date())
    expect(result).toEqual({ lock, written: false })
    expect(writeLock_).toHaveBeenCalledTimes(2)
  })

  it("passes any other failure on", async () => {
    const writeLock_ = jest.fn().mockRejectedValue(new Error("connection reset"))
    await expect(lockCart.call({ writeLock_ } as never, "cart_1", run, new Date())).rejects.toThrow(
      "connection reset"
    )
    expect(writeLock_).toHaveBeenCalledTimes(1)
  })
})
