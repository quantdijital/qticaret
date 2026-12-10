import { z } from "@medusajs/framework/zod"
import { startFakeWooCommerce } from "@qticaret/testing"
import type { FakeWooCommerce } from "@qticaret/testing"
import { createMemoryFailureLog } from "../../../clients/failure-log"
import { checkWooCommerce, readWooCommerceShop } from "../check"
import { createWooCommerceApi } from "../client"

const key = {
  consumerKey: `ck_${"a1b2c3d4e5".repeat(4)}`,
  consumerSecret: `cs_${"f6e7d8c9b0".repeat(4)}`,
}
const credentials = { siteUrl: "https://shop.example.com", ...key }
const noWait = () => Promise.resolve()
const failures = createMemoryFailureLog()
const local = { sleep: noWait, failureLog: () => failures }

describe("WooCommerce account check (adr/0027 §4, adr/0042)", () => {
  let fake: FakeWooCommerce

  beforeAll(async () => {
    fake = await startFakeWooCommerce(key)
  })

  afterAll(async () => {
    await fake.close()
  })

  it("reads the shop's name, currency and counts, a record of each list", async () => {
    const shop = await readWooCommerceShop(
      createWooCommerceApi(credentials, { origin: fake.url, ...local }),
      AbortSignal.timeout(5_000)
    )
    expect(shop).toEqual({ name: "Bıçak Atölyesi", currency: "TRY", orders: 3, customers: 3 })
    expect(fake.calls.filter((call) => call.query["per_page"] === "1")).toHaveLength(2)
  })

  it("reads at most 64 KB per answer, where a run's page may take 10 MB (M3)", async () => {
    const api = createWooCommerceApi(credentials, { origin: fake.url, ...local })
    fake.oversize(70 * 1024)
    await expect(readWooCommerceShop(api, AbortSignal.timeout(5_000))).rejects.toMatchObject({
      providerCode: "woocommerce.page_too_large",
    })
    fake.oversize(70 * 1024)
    const { data } = await api.get(["orders"], z.array(z.unknown()))
    expect(data).toHaveLength(3)
  })

  it("tells the key's faults from the address's, and says nothing when the site is busy", async () => {
    const signal = AbortSignal.timeout(5_000)
    const options = { origin: fake.url, ...local }
    expect(await checkWooCommerce(credentials, signal, options)).toBe("valid")
    expect(
      await checkWooCommerce(
        { ...credentials, consumerKey: `ck_${"9".repeat(40)}` },
        signal,
        options
      )
    ).toBe("secret_invalid")
    fake.cannotView(true)
    expect(await checkWooCommerce(credentials, signal, options)).toBe("secret_invalid")
    fake.cannotView(false)
    expect(
      await checkWooCommerce({ ...credentials, siteUrl: "https://10.0.0.8" }, signal, {
        ...local,
        origin: null,
      })
    ).toBe("merchant_invalid")
    expect(
      await checkWooCommerce({ ...credentials, siteUrl: "http://shop.example.com" }, signal, {
        ...local,
        origin: null,
      })
    ).toBe("merchant_invalid")
    // A person waits: the first refusal is no verdict, nothing is waited out
    fake.rateLimit(3, 1)
    fake.calls.length = 0
    await expect(checkWooCommerce(credentials, signal, options)).rejects.toMatchObject({
      providerCode: "woocommerce.unreachable",
      retryable: true,
    })
    expect(fake.calls).toHaveLength(1)
    fake.rateLimit(0)
  })
})
