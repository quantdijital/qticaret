import { z } from "@medusajs/framework/zod"
import { createMemoryFailureLog } from "../../../clients/failure-log"
import type { Transport, TransportResponse } from "../../../clients/transport"
import { ProviderError } from "../../../errors"
import { WOOCOMMERCE_CHECK_BYTES, createWooCommerceApi } from "../client"
import type { WooCommerceApiOptions } from "../client"

/** A hostile site cannot hold a run (security review M2, M3). */

const credentials = {
  siteUrl: "https://shop.example.com",
  consumerKey: `ck_${"a1b2c3d4e5".repeat(4)}`,
  consumerSecret: `cs_${"f6e7d8c9b0".repeat(4)}`,
}
const fullPage = JSON.stringify(Array.from({ length: 100 }, (_, id) => ({ id })))
const answer = (
  status: number,
  text: string,
  headers: Record<string, string> = {}
): TransportResponse => ({
  status,
  header: (name) => headers[name.toLowerCase()] ?? null,
  text,
})

/** A clock that moves only when the client waits, or when the site takes its time. */
function clock() {
  let at = 0
  return {
    now: () => at,
    sleep: (ms: number) => {
      at += ms
      return Promise.resolve()
    },
    pass: (ms: number) => {
      at += ms
    },
  }
}

const codeOf = async (work: () => Promise<unknown>) => {
  try {
    await work()
  } catch (error) {
    return error instanceof ProviderError
      ? `${error.providerCode}${error.retryable ? " (retryable)" : ""}`
      : String(error)
  }
  return "no error"
}

const readAll = async (api: ReturnType<typeof createWooCommerceApi>) => {
  let pages = 0
  for await (const page of api.pages(["orders"], z.unknown())) {
    pages += page.items.length > 0 ? 1 : 0
  }
  return pages
}

describe("WooCommerce run budgets", () => {
  const failures = createMemoryFailureLog()
  const api = (transport: Transport, time: ReturnType<typeof clock>, extra = {}) =>
    createWooCommerceApi(credentials, {
      origin: null,
      transport,
      now: time.now,
      sleep: time.sleep,
      failureLog: () => failures,
      ...extra,
    } satisfies WooCommerceApiOptions)

  it("stops a run past its time budget, between pages", async () => {
    const time = clock()
    let calls = 0
    // Each page takes the site an hour; the list never ends
    const slow: Transport = () => {
      calls += 1
      time.pass(60 * 60 * 1000)
      return Promise.resolve(answer(200, fullPage))
    }
    expect(await codeOf(() => readAll(api(slow, time, { budgetMs: 2 * 60 * 60 * 1000 })))).toBe(
      "woocommerce.run_budget_spent (retryable)"
    )
    expect(calls).toBe(2)
  })

  it("stops a run whose refusals were waited out past its time budget", async () => {
    const time = clock()
    const busy: Transport = () => Promise.resolve(answer(429, "", { "retry-after": "60" }))
    expect(await codeOf(() => readAll(api(busy, time, { budgetMs: 90_000 })))).toBe(
      "woocommerce.run_budget_spent (retryable)"
    )
  })

  it("caps the time spent waiting: nine 429s of five minutes and an answer, page after page", async () => {
    const time = clock()
    let calls = 0
    // The reviewer's site: nine refusals asking five minutes each, then a full page
    const stubborn: Transport = () => {
      calls += 1
      return Promise.resolve(
        calls % 10 === 0 ? answer(200, fullPage) : answer(429, "", { "retry-after": "300" })
      )
    }
    expect(await codeOf(() => readAll(api(stubborn, time)))).toBe(
      "woocommerce.wait_budget_spent (retryable)"
    )
    // 30 minutes of waits in all: the seventh five-minute wait goes past it
    expect(calls).toBe(7)
    expect(time.now()).toBeLessThanOrEqual(30 * 60 * 1000)
  })

  it("caps the bytes one client reads", async () => {
    const time = clock()
    let calls = 0
    const endless: Transport = () => {
      calls += 1
      return Promise.resolve(answer(200, fullPage))
    }
    const bytes = Buffer.byteLength(fullPage)
    expect(await codeOf(() => readAll(api(endless, time, { maxBytes: bytes * 2.5 })))).toBe(
      "woocommerce.byte_budget_spent (retryable)"
    )
    expect(calls).toBe(3)
  })

  it("lets a call ask for a smaller answer than a page (the panel's check: 64 KB)", async () => {
    const time = clock()
    const asked: number[] = []
    const big: Transport = (request) => {
      asked.push(request.maxResponseBytes)
      return Promise.resolve(answer(200, "[]"))
    }
    const client = api(big, time)
    await client.get(["orders"], z.unknown())
    await client.get(["orders"], z.unknown(), { maxBytes: WOOCOMMERCE_CHECK_BYTES })
    expect(asked).toEqual([10 * 1024 * 1024, 64 * 1024])
  })
})
