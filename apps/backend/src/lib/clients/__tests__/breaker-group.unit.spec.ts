import { z } from "@medusajs/framework/zod"
import { isProviderError } from "../../errors"
import { breakerPerGroup } from "../circuit-breaker"
import { createHttpClient } from "../http-client"
import type { Transport } from "../transport"

/** docs/entegrasyonlar/pazaryeri-standardi.md §2: a group's 5xx opens its own breaker alone. */
describe("circuit breaker per call group", () => {
  const failures = { failureThreshold: 2, resetAfterMs: 60_000 }

  it("keeps one breaker per group and the client's own for calls without one", () => {
    const breakerFor = breakerPerGroup(failures, () => 0)

    expect(breakerFor("orders")).toBe(breakerFor("orders"))
    expect(breakerFor("orders")).not.toBe(breakerFor("product_write"))
    expect(breakerFor()).toBe(breakerFor(undefined))
    // A name that is not a group word shares the client's breaker, never grows the map
    expect(breakerFor("Not A Group!")).toBe(breakerFor())
  })

  it("lets order reads through while product writes' breaker is open", async () => {
    const transport: Transport = (request) =>
      Promise.resolve({
        status: request.url.includes("/products") ? 503 : 200,
        header: () => null,
        text: "{}",
      })
    const client = createHttpClient({
      provider: "fake_marketplace",
      baseUrl: "https://marketplace.example",
      transport,
      retry: { attempts: 1 },
      circuitBreaker: failures,
      failureLog: () => ({ note: () => Promise.resolve(), recent: () => Promise.resolve([]) }),
      sleep: () => Promise.resolve(),
    })
    const call = (path: string, group: string) =>
      client
        .request({ path, breakerGroup: group, schema: z.object({}) })
        .then(() => "ok")
        .catch((error: unknown) => (isProviderError(error) ? error.providerCode : "other"))

    expect(await call("/products", "product_write")).toBe("http_503")
    expect(await call("/products", "product_write")).toBe("http_503")
    expect(await call("/products", "product_write")).toBe("circuit_open")
    expect(await call("/orders", "orders")).toBe("ok")
  })
})
