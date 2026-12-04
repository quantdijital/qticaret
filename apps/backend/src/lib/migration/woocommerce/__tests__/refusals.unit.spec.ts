import { createServer } from "node:http"
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import { z } from "@medusajs/framework/zod"
import { startFakeWooCommerce } from "@qticaret/testing"
import type { FakeWooCommerce } from "@qticaret/testing"
import { createMemoryFailureLog } from "../../../clients/failure-log"
import { TransportRefusal, fetchTransport, safeTransport } from "../../../clients/transport"
import type { Transport, TransportRequest } from "../../../clients/transport"
import { ProviderError } from "../../../errors"
import { runWithRequestContext } from "../../../logging/context"
import { SafeFetchError, isSafeFetchError } from "../../../security"
import { fetchAsPublic } from "../../../security/safe-fetch/__tests__/helpers"
import { checkWooCommerce } from "../check"
import { WOOCOMMERCE_TIMEOUT_MS, createWooCommerceApi } from "../client"
import type { WooCommerceApiOptions } from "../client"
import { CALL_HEADER, observedTransport } from "../observed"

/** What the client refuses to reach, and what never leaves for the owner's site. */

const key = {
  consumerKey: `ck_${"a1b2c3d4e5".repeat(4)}`,
  consumerSecret: `cs_${"f6e7d8c9b0".repeat(4)}`,
}
const credentials = { siteUrl: "https://shop.example.com", ...key }
const failures = createMemoryFailureLog()
const local: WooCommerceApiOptions = {
  sleep: () => Promise.resolve(),
  failureLog: () => failures,
}

const failureOf = async (work: () => Promise<unknown>) => {
  try {
    await work()
  } catch (error) {
    return error instanceof ProviderError
      ? { code: error.providerCode, retryable: error.retryable }
      : { code: `not a provider error: ${String(error)}`, retryable: null }
  }
  return { code: "no error", retryable: null }
}
const codeOf = async (work: () => Promise<unknown>) => (await failureOf(work)).code

const listen = async (server: Server) => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  return (server.address() as AddressInfo).port
}
const close = (server: Server) =>
  new Promise<void>((resolve) => {
    server.closeAllConnections()
    server.close(() => {
      resolve()
    })
  })

describe("WooCommerce client refusals (security review)", () => {
  let fake: FakeWooCommerce

  beforeAll(async () => {
    fake = await startFakeWooCommerce(key)
  })

  afterAll(async () => {
    await fake.close()
  })

  it("refuses http, a port, an IP literal or an internal name before anything is sent", async () => {
    let sent = 0
    const send: Transport = () => {
      sent += 1
      return Promise.reject(new Error("sent"))
    }
    for (const siteUrl of [
      "http://shop.example.com",
      "https://shop.example.com:8443",
      "https://127.0.0.1",
      "https://postgres",
      "https://redis.local",
    ]) {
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
  ])("reads the private address %s as unreachable (safeTransport)", async (origin) => {
    const client = createWooCommerceApi(credentials, { ...local, origin, transport: safeTransport })
    expect(await failureOf(() => client.get(["orders"], z.unknown()))).toEqual({
      code: "woocommerce.unreachable",
      retryable: true,
    })
  })

  it("answers a check alike for a private address and a name that does not resolve (M1)", async () => {
    const signal = AbortSignal.timeout(5_000)
    // What safeTransport throws for a name whose DNS answer is private, and for one with none
    const privateName: Transport = () =>
      Promise.reject(
        new TransportRefusal("refused: address_not_allowed", {
          cause: new SafeFetchError("address_not_allowed"),
        })
      )
    const noName: Transport = () => Promise.reject(new SafeFetchError("dns_failed"))
    const verdict = (transport: Transport) =>
      failureOf(() => checkWooCommerce(credentials, signal, { ...local, origin: null, transport }))
    const internal = await verdict(privateName)
    expect(internal).toEqual({ code: "woocommerce.unreachable", retryable: true })
    expect(await verdict(noName)).toEqual(internal)
  })

  it("refuses a redirect and never follows it with the key", async () => {
    // The redirect's target, which must never be asked
    let targetHits = 0
    const target = createServer((_req, res) => {
      targetHits += 1
      res.end("[]")
    })
    const targetPort = await listen(target)
    fake.redirectTo(`http://127.0.0.1:${String(targetPort)}`)
    fake.calls.length = 0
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
    const api = (inner: Transport) =>
      createWooCommerceApi(credentials, { ...local, origin: fake.url, transport: inner })
    expect(await codeOf(() => api(transport).get(["orders"], z.unknown()))).toBe(
      "woocommerce.site_redirects"
    )
    expect(fake.calls).toHaveLength(1)
    expect(targetHits).toBe(0)
    fake.redirectTo(null)
    // A 3xx without a place to go is the same fault
    const bare: Transport = () => Promise.resolve({ status: 302, header: () => null, text: "" })
    expect(await codeOf(() => api(bare).get(["orders"], z.unknown()))).toBe(
      "woocommerce.site_redirects"
    )
    await close(target)
  })

  it("sends the site neither our request id nor the call's tag (L2), with a 30 s timeout", async () => {
    const sent: TransportRequest[] = []
    const record: Transport = (request) => {
      sent.push(request)
      return Promise.resolve({ status: 200, header: () => null, text: "[]" })
    }
    const client = createWooCommerceApi(credentials, { ...local, origin: null, transport: record })
    await runWithRequestContext({ requestId: "req-12345678" }, () =>
      client.get(["orders"], z.unknown())
    )
    expect(Object.keys(sent[0]?.headers ?? {}).sort()).toEqual(["accept", "authorization"])
    expect(sent[0]?.headers).not.toHaveProperty("x-request-id")
    expect(sent[0]?.headers).not.toHaveProperty(CALL_HEADER)
    expect(sent[0]?.timeoutMs).toBe(WOOCOMMERCE_TIMEOUT_MS)
    expect(WOOCOMMERCE_TIMEOUT_MS).toBe(30_000)
  })

  it("ends a call whose body trickles in past the timeout (L4)", async () => {
    const trickle = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" })
      res.write("[")
      const drip = setInterval(() => res.write(" "), 50)
      res.on("close", () => {
        clearInterval(drip)
      })
    })
    const port = await listen(trickle)
    const started = Date.now()
    const client = createWooCommerceApi(credentials, {
      ...local,
      origin: `http://127.0.0.1:${String(port)}`,
      transport: fetchTransport,
      timeoutMs: 300,
      patient: false,
    })
    expect(await failureOf(() => client.get(["orders"], z.unknown()))).toEqual({
      code: "woocommerce.unreachable",
      retryable: true,
    })
    expect(Date.now() - started).toBeLessThan(3_000)
    await close(trickle)
  })

  it("keeps nothing of a call given up before its transport settled (L1)", async () => {
    let settle: (() => void) | undefined
    const late: Transport = () =>
      new Promise((resolve) => {
        settle = () => {
          resolve({ status: 200, header: () => null, text: "[]" })
        }
      })
    const observed = observedTransport(late)
    const id = observed.tag()
    const request = {
      url: "https://shop.example.com/x",
      method: "GET",
      headers: { [CALL_HEADER]: id },
      timeoutMs: 1_000,
      maxResponseBytes: 1_000,
    }
    const pending = observed.transport(request)
    // The client gave up (an abort, its backstop) and took the call's outcome: none yet
    expect(observed.take(id)).toBeUndefined()
    settle?.()
    await pending
    expect(observed.held()).toBe(0)
    // An id the transport never saw leaves nothing either (an open circuit)
    expect(observed.take(observed.tag())).toBeUndefined()
    expect(observed.held()).toBe(0)
  })
})
