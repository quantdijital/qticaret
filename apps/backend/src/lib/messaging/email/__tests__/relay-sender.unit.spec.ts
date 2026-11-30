import {
  MemoryNonceStore,
  privateKeyFromSeed,
  signerFromPrivateKey,
  verifySignedRequest,
} from "@qticaret/server-kit"
import { EMAIL_RELAY_PATHS } from "@qticaret/types/control-plane"
import type { EmailSenderView } from "@qticaret/types/control-plane"
import { TENANT_ID, TEST_ONLY_TENANT_SEED } from "@qticaret/types/control-plane/testing"
import { forgetProcessCaches } from "../../../cache/process-caches"
import { fetchRelaySender, localPartOf, relaySender, relaySenderUsable } from "../relay-sender"
import type { RelaySender } from "../relay-sender"
import { relayDomainOf } from "../relay-sender-view"

const shop = signerFromPrivateKey(privateKeyFromSeed(TEST_ONLY_TENANT_SEED))
const ENDPOINT = { url: "http://cp.internal:9100", tenantId: TENANT_ID, signer: shop }

const SENDER: RelaySender = {
  domain: "shop.com.tr",
  status: "verified",
  records: [
    {
      type: "CNAME",
      name: "abc._domainkey.shop.com.tr",
      value: "abc.dkim.amazonses.com",
      purpose: "dkim",
    },
    { type: "TXT", name: "_dmarc.shop.com.tr", value: "v=DMARC1; p=none;", purpose: "dmarc" },
  ],
}

const answer = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

const view = (sender: RelaySender | null): EmailSenderView => ({ sender })

describe("the relay's sender (docs/27 M1)", () => {
  beforeEach(() => {
    forgetProcessCaches()
  })

  it("reads the sender with a GET signed by the shop", async () => {
    let seen: { url: string; init: RequestInit } | undefined
    const read = await fetchRelaySender(ENDPOINT, {
      fetch: (url, init) => {
        seen = { url, init }
        return answer(200, view(SENDER))
      },
    })
    expect(read).toEqual(SENDER)
    expect(seen?.url).toBe(`http://cp.internal:9100${EMAIL_RELAY_PATHS.sender}`)
    expect(seen?.init.method).toBe("GET")
    expect(seen?.init.redirect).toBe("error")
    const verified = await verifySignedRequest(
      {
        method: "GET",
        path: EMAIL_RELAY_PATHS.sender,
        headers: Object.fromEntries(new Headers(seen?.init.headers).entries()),
        body: Buffer.from(""),
      },
      {
        publicKey: (kid, tenant) =>
          kid === shop.kid && tenant === TENANT_ID ? shop.privateKey : undefined,
        nonces: new MemoryNonceStore(),
      }
    )
    expect(verified.ok).toBe(true)
  })

  it("answers null when none is set up, undefined when the control plane cannot say", async () => {
    expect(await fetchRelaySender(ENDPOINT, { fetch: () => answer(200, view(null)) })).toBeNull()
    expect(
      await fetchRelaySender(ENDPOINT, { fetch: () => Promise.reject(new Error("down")) })
    ).toBeUndefined()
    expect(
      await fetchRelaySender(ENDPOINT, {
        fetch: () => answer(401, { message: "signature.invalid" }),
      })
    ).toBeUndefined()
    expect(
      await fetchRelaySender(ENDPOINT, { fetch: () => answer(200, { sender: { domain: 1 } }) })
    ).toBeUndefined()
  })

  it("keeps an answer five minutes, reads again when asked fresh, keeps the last on a failure", async () => {
    let calls = 0
    let now = 1_000_000
    let next: () => Promise<Response> = () => answer(200, view(SENDER))
    const options = {
      now: () => now,
      fetch: () => {
        calls += 1
        return next()
      },
    }
    expect(await relaySender(ENDPOINT, options)).toEqual(SENDER)
    now += 60_000
    expect(await relaySender(ENDPOINT, options)).toEqual(SENDER)
    expect(calls).toBe(1)
    next = () => Promise.reject(new Error("down"))
    expect(await relaySender(ENDPOINT, { ...options, fresh: true })).toEqual(SENDER)
    expect(calls).toBe(2)
    next = () => answer(200, view({ ...SENDER, status: "paused" }))
    now += 5 * 60_000
    expect((await relaySender(ENDPOINT, options))?.status).toBe("paused")
    expect(calls).toBe(3)
  })

  it("is undefined when never read", async () => {
    expect(
      await relaySender(ENDPOINT, { fetch: () => Promise.reject(new Error("down")) })
    ).toBeUndefined()
  })

  it("takes mail when verified or paused only", () => {
    expect(relaySenderUsable(SENDER)).toBe(true)
    expect(relaySenderUsable({ ...SENDER, status: "paused" })).toBe(true)
    expect(relaySenderUsable({ ...SENDER, status: "pending_dns" })).toBe(false)
    expect(relaySenderUsable({ ...SENDER, status: "failed" })).toBe(false)
    expect(relaySenderUsable(null)).toBe(false)
    expect(relaySenderUsable(undefined)).toBe(false)
  })

  it("takes a plain local part only", () => {
    expect(localPartOf("bildirim@magaza.test")).toBe("bildirim")
    expect(localPartOf("a b@x.com")).toBeNull()
    expect(localPartOf("@x.com")).toBeNull()
    expect(localPartOf(null)).toBeNull()
  })

  it("shows the sender in the card's shape", () => {
    expect(relayDomainOf({ ...SENDER, status: "pending_dns" }, "siparis")).toEqual({
      name: "shop.com.tr",
      local_part: "siparis",
      status: "pending",
      records: [
        {
          record: "dkim",
          type: "CNAME",
          name: "abc._domainkey.shop.com.tr",
          value: "abc.dkim.amazonses.com",
        },
        { record: "dmarc", type: "TXT", name: "_dmarc.shop.com.tr", value: "v=DMARC1; p=none;" },
      ],
      checked_at: null,
      verified_at: null,
    })
    expect(relayDomainOf({ ...SENDER, status: "failed" }, "x").status).toBe("failure")
    expect(relayDomainOf({ ...SENDER, status: "paused" }, "x").status).toBe("paused")
  })
})
