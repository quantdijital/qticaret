import { startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import { trendyolHealthCheck } from "../../../integrations/health/trendyol-check"

describe("Trendyol health check (adr/0092 §7, security review D2)", () => {
  let fake: FakeTrendyol
  const account = () => ({
    settings: { seller_id: fake.account.sellerId, test_mode: false },
    secrets: { api_key: fake.account.apiKey, api_secret: fake.account.apiSecret },
  })
  const signal = () => AbortSignal.timeout(5_000)

  beforeAll(async () => {
    fake = await startFakeTrendyol()
    process.env["TRENDYOL_BASE_URL"] = fake.url
  })

  afterAll(async () => {
    Reflect.deleteProperty(process.env, "TRENDYOL_BASE_URL")
    await fake.close()
  })

  beforeEach(() => {
    fake.requests.length = 0
  })

  it("asks nobody, nor reads the account, while the package has no Trendyol", async () => {
    const read = jest.fn(() => Promise.resolve(account()))
    const check = trendyolHealthCheck(read, () => Promise.resolve(false))

    await expect(check.check(signal())).resolves.toEqual({ status: "not_configured" })
    expect(read).not.toHaveBeenCalled()
    expect(fake.requests).toEqual([])
  })

  it("is not configured without an account, and checks a stored one", async () => {
    const on = () => Promise.resolve(true)

    await expect(
      trendyolHealthCheck(() => Promise.resolve(null), on).check(signal())
    ).resolves.toEqual({ status: "not_configured" })
    await expect(
      trendyolHealthCheck(() => Promise.resolve(account()), on).check(signal())
    ).resolves.toEqual({ status: "ok" })
    expect(fake.requests).toHaveLength(1)
  })
})
