import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { z } from "@medusajs/framework/zod"
import { startFakeWooCommerce, wooCustomer } from "@qticaret/testing"
import type { FakeWooCommerce } from "@qticaret/testing"
import { TransportRefusal } from "../../../clients/transport"
import type { Transport } from "../../../clients/transport"
import type { FailureLog } from "../../../clients/failure-log"
import { ProviderError } from "../../../errors"
import { isSafeFetchError } from "../../../security"
import { fetchAsPublic } from "../../../security/safe-fetch/__tests__/helpers"
import { createWooCommerceApi } from "../client"
import type { WooCommerceApiOptions } from "../client"

const key = {
  consumerKey: `ck_${"a1b2c3d4e5".repeat(4)}`,
  consumerSecret: `cs_${"f6e7d8c9b0".repeat(4)}`,
}
const credentials = { siteUrl: "https://shop.example.com", ...key }
const basic = Buffer.from(`${key.consumerKey}:${key.consumerSecret}`).toString("base64")
const Customer = z.looseObject({ id: z.number(), email: z.string().max(254) })

const codeOf = async (work: () => Promise<unknown>): Promise<string> => {
  try {
    await work()
  } catch (error) {
    return error instanceof ProviderError
      ? error.providerCode
      : `not a provider error: ${String(error)}`
  }
  return "no error"
}

describe("WooCommerce REST API v3 client (adr/0042)", () => {
  let fake: FakeWooCommerce
  const lines: string[] = []
  const notes: string[] = []
  const sleeps: number[] = []
  const capture = (fields: unknown, message?: string) => {
    lines.push(JSON.stringify({ fields, message }))
  }
  const failureLog: FailureLog = {
    note: (provider, failure) => {
      notes.push(JSON.stringify({ provider, failure }))
      return Promise.resolve()
    },
    recent: () => Promise.resolve([]),
  }
  const quiet: WooCommerceApiOptions = {
    sleep: (ms) => {
      sleeps.push(ms)
      return Promise.resolve()
    },
    now: () => 1_000_000,
    logger: { error: capture, warn: capture, info: capture, debug: capture },
    failureLog: () => failureLog,
  }
  const api = (options: WooCommerceApiOptions = {}, who = credentials) =>
    createWooCommerceApi(who, { origin: fake.url, ...quiet, ...options })

  beforeAll(async () => {
    fake = await startFakeWooCommerce(key)
  })

  afterAll(async () => {
    await fake.close()
  })

  beforeEach(() => {
    fake.calls.length = 0
    sleeps.length = 0
    fake.rateLimit(0)
    fake.cannotView(false)
    fake.redirectTo(null)
  })

  it("reads a list a hundred at a time, with Basic auth and never a key in the query", async () => {
    fake.data.lists["customers"] = Array.from({ length: 250 }, (_, index) => wooCustomer(index + 1))
    const pages = []
    for await (const page of api().pages(["customers"], Customer, { query: { orderby: "id" } })) {
      pages.push(page)
    }
    expect(pages.map((page) => [page.page, page.items.length])).toEqual([
      [1, 100],
      [2, 100],
      [3, 50],
    ])
    expect(pages[0]).toMatchObject({ total: 250, totalPages: 3 })
    expect(pages[2]?.items.at(-1)?.id).toBe(250)
    expect(fake.calls.map((call) => call.query)).toEqual(
      [1, 2, 3].map((page) => ({ orderby: "id", page: String(page), per_page: "100" }))
    )
    expect(fake.calls.every((call) => call.basic && call.path === "/wp-json/wc/v3/customers")).toBe(
      true
    )

    // A resumed run starts at its page
    fake.calls.length = 0
    const resumed = []
    for await (const page of api().pages(["customers"], Customer, { from: 3 })) {
      resumed.push(page.page)
    }
    expect(resumed).toEqual([3])
  })

  it("stops on a short page when the site sends no paging headers", async () => {
    fake.data.lists["coupons"] = [{ id: 1 }, { id: 2 }]
    const seen = []
    for await (const page of api().pages(["coupons"], z.unknown())) {
      seen.push(page.items.length)
    }
    expect(seen).toEqual([2])
  })

  it("refuses a query naming the key", async () => {
    await expect(
      api().get(["orders"], z.unknown(), { query: { consumer_key: "x" } })
    ).rejects.toThrow(/cannot name consumer_key/)
    expect(fake.calls).toHaveLength(0)
  })

  it("tells a refused key (401) from one that cannot read (403) and a missing API (404)", async () => {
    const wrong = { ...credentials, consumerSecret: `cs_${"0".repeat(40)}` }
    expect(await codeOf(() => api({}, wrong).get(["orders"], z.unknown()))).toBe(
      "woocommerce.key_refused"
    )
    fake.cannotView(true)
    expect(await codeOf(() => api().get(["orders"], z.unknown()))).toBe(
      "woocommerce.key_cannot_read"
    )
    fake.cannotView(false)
    expect(await codeOf(() => api().get(["nothing-here"], z.unknown()))).toBe(
      "woocommerce.not_found"
    )
  })

  it("waits out a 429 for as long as Retry-After says, two calls at once", async () => {
    fake.rateLimit(2, 7)
    const answer = await api().get(["orders"], z.array(z.unknown()))
    expect(answer.data).toHaveLength(3)
    expect(fake.calls).toHaveLength(3)
    expect(sleeps).toContain(7_000)
    expect(sleeps.every((ms) => ms >= 7_000)).toBe(true)
  })

  it("gives the site up after ten refusals in a row", async () => {
    fake.rateLimit(50, 1)
    expect(await codeOf(() => api().get(["orders"], z.unknown()))).toBe("woocommerce.site_busy")
    expect(fake.calls).toHaveLength(10)
  })

  it("gives up at once on a wait longer than five minutes, or when not patient", async () => {
    fake.rateLimit(5, 3_600)
    expect(await codeOf(() => api().get(["orders"], z.unknown()))).toBe("woocommerce.site_busy")
    expect(fake.calls).toHaveLength(1)
    fake.calls.length = 0
    fake.rateLimit(5, 1)
    expect(await codeOf(() => api({ patient: false }).get(["orders"], z.unknown()))).toBe(
      "woocommerce.unreachable"
    )
    expect(fake.calls).toHaveLength(1)
  })

  it("refuses a page over 10 MB", async () => {
    fake.oversize(10 * 1024 * 1024 + 1)
    expect(await codeOf(() => api().get(["orders"], z.unknown()))).toBe(
      "woocommerce.page_too_large"
    )
  })

  it("refuses an http:// site before anything is sent", async () => {
    let sent = 0
    const send: Transport = () => {
      sent += 1
      return Promise.reject(new Error("sent"))
    }
    for (const siteUrl of ["http://shop.example.com", "https://shop.example.com:8443", "ftp://x"]) {
      expect(
        await codeOf(() =>
          Promise.resolve().then(() =>
            createWooCommerceApi({ ...credentials, siteUrl }, { origin: null, transport: send })
          )
        )
      ).toBe("woocommerce.site_url_invalid")
    }
    expect(sent).toBe(0)
  })

  it.each([
    "https://127.0.0.1",
    "https://[::1]",
    "https://10.1.2.3",
    "https://192.168.1.10",
    "https://169.254.169.254",
    "https://localhost",
  ])("refuses the private or loopback address %s (safeTransport)", async (siteUrl) => {
    const client = createWooCommerceApi({ ...credentials, siteUrl }, { ...quiet, origin: null })
    expect(await codeOf(() => client.get(["orders"], z.unknown()))).toBe(
      "woocommerce.address_refused"
    )
  })

  it("refuses a redirect and never follows it with the key", async () => {
    // The redirect's target, which must never be asked
    const target = createServer((_req, res) => {
      res.end("[]")
    })
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve))
    const targetPort = (target.address() as AddressInfo).port
    fake.redirectTo(`http://127.0.0.1:${String(targetPort)}`)
    const port = Number(new URL(fake.url).port)
    // safeTransport's own rules with the local fake taken for a public host
    const asPublic = fetchAsPublic()
    const transport: Transport = async (request) => {
      try {
        const answer = await asPublic(request.url, {
          method: request.method,
          headers: request.headers,
          timeoutMs: request.timeoutMs,
          maxResponseBytes: request.maxResponseBytes,
          redirect: "error",
          allowedPorts: [port, targetPort],
        })
        return { status: answer.status, header: () => null, text: answer.body.toString("utf8") }
      } catch (error) {
        if (isSafeFetchError(error) && error.reason === "redirect_not_allowed") {
          throw new TransportRefusal(`refused: ${error.reason}`, { cause: error })
        }
        throw error
      }
    }
    let targetHits = 0
    target.on("request", () => {
      targetHits += 1
    })
    expect(await codeOf(() => api({ transport }).get(["orders"], z.unknown()))).toBe(
      "woocommerce.site_redirects"
    )
    expect(fake.calls).toHaveLength(1)
    expect(targetHits).toBe(0)
    // A 3xx without a place to go is the same fault
    const bare: Transport = () => Promise.resolve({ status: 302, header: () => null, text: "" })
    expect(await codeOf(() => api({ transport: bare }).get(["orders"], z.unknown()))).toBe(
      "woocommerce.site_redirects"
    )
    await new Promise<void>((resolve) => {
      target.close(() => {
        resolve()
      })
    })
  })

  it("keeps the key and secret out of every error, log line and failure note", async () => {
    const errors: unknown[] = []
    const keep = async (work: () => Promise<unknown>) => {
      try {
        await work()
      } catch (error) {
        errors.push(error)
      }
    }
    lines.length = 0
    notes.length = 0
    fake.cannotView(true)
    await keep(() => api().get(["orders", "1001"], z.unknown()))
    fake.cannotView(false)
    fake.rateLimit(50, 1)
    await keep(() => api().get(["orders"], z.unknown()))
    fake.rateLimit(0)
    fake.oversize(10 * 1024 * 1024 + 1)
    await keep(() => api().get(["orders"], z.unknown()))
    await keep(() => api().get(["orders"], z.object({ nope: z.string() })))
    await keep(async () =>
      createWooCommerceApi(
        { ...credentials, siteUrl: "https://127.0.0.1" },
        { ...quiet, origin: null }
      ).get(["orders"], z.unknown())
    )
    expect(errors).toHaveLength(5)
    const said = [
      ...lines,
      ...notes,
      ...errors.map((error) =>
        error instanceof Error
          ? [error.message, error.stack, JSON.stringify(error), String(error.cause)].join("\n")
          : String(error)
      ),
    ].join("\n")
    expect(lines.length).toBeGreaterThan(0)
    for (const secret of [key.consumerKey, key.consumerSecret, basic]) {
      expect(said).not.toContain(secret)
    }
    // Paths are logged without the record's number
    expect(said).toContain("/wp-json/wc/v3/orders/:id")
    expect(said).not.toContain("1001")
  })
})
