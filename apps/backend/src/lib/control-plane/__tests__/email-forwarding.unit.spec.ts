import { privateKeyFromSeed, signerFromPrivateKey } from "@qticaret/server-kit"
import { EMAIL_FORWARDING_PATHS } from "@qticaret/types/control-plane"
import type { EmailForwardingView } from "@qticaret/types/control-plane"
import { FIXED_NOW, TENANT_ID, TEST_ONLY_TENANT_SEED } from "@qticaret/types/control-plane/testing"
import { changeEmailForwarding, emailForwardingView } from "../email-forwarding"

/** docs/27 M6: the shop's forwarding, read and changed at the control plane, signed. */

const shop = signerFromPrivateKey(privateKeyFromSeed(TEST_ONLY_TENANT_SEED))
const ENDPOINT = { url: "http://control-plane.internal:9000", tenantId: TENANT_ID, signer: shop }
const now = () => FIXED_NOW

const VIEW: EmailForwardingView = {
  forwarding: {
    domain: "shop.example",
    sender_ready: true,
    mx: {
      state: "ours",
      records: [
        {
          type: "MX",
          name: "shop.example",
          value: "10 inbound-smtp.eu-central-1.amazonaws.com",
          purpose: "inbound_mx",
        },
      ],
    },
    enabled: true,
    catch_all_target_id: null,
    targets: [{ id: "emfwt_1", address_masked: "o***@gmail.com", status: "verified" }],
    routes: [{ id: "emfwr_1", local_part: "info", target_id: "emfwt_1" }],
    daily_cap: 200,
    forwarded_today: 3,
  },
}

function controlPlane(answer: () => Response) {
  const received: { url: string; init: RequestInit }[] = []
  const fetch = (url: string, init: RequestInit) => {
    received.push({ url, init })
    return Promise.resolve(answer())
  }
  return { fetch, received }
}

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status })

describe("the shop's e-mail forwarding at the control plane", () => {
  it("reads the view, signed, no redirect", async () => {
    const { fetch, received } = controlPlane(() => json(VIEW, 200))
    await expect(emailForwardingView({ endpoint: ENDPOINT, fetch, now })).resolves.toEqual({
      kind: "view",
      view: VIEW,
    })
    expect(received[0]?.url).toBe(`${ENDPOINT.url}${EMAIL_FORWARDING_PATHS.forwarding}`)
    expect(received[0]?.init).toMatchObject({ method: "GET", redirect: "error" })
    expect((received[0]?.init.headers as Record<string, string>)["x-qt-tenant"]).toBeDefined()
  })

  it("sends one change as the contract's strict body", async () => {
    const { fetch, received } = controlPlane(() => json(VIEW, 200))
    const result = await changeEmailForwarding(
      { action: "add_route", local_part: "info", target_id: "emfwt_1" },
      { endpoint: ENDPOINT, fetch, now }
    )
    expect(result.kind).toBe("view")
    expect(JSON.parse(received[0]?.init.body as string)).toEqual({
      action: "add_route",
      local_part: "info",
      target_id: "emfwt_1",
    })
  })

  it("refuses a malformed change without calling", async () => {
    const { fetch, received } = controlPlane(() => json(VIEW, 200))
    const result = await changeEmailForwarding(
      { action: "add_route", local_part: "Bad Part", target_id: "emfwt_1" },
      { endpoint: ENDPOINT, fetch, now }
    )
    expect(result).toEqual({ kind: "refused", reason: "invalid" })
    expect(received).toHaveLength(0)
  })

  it("passes the control plane's refusal on by key", async () => {
    const { fetch } = controlPlane(() => json({ message: "email_forwarding.mx_other" }, 409))
    await expect(
      changeEmailForwarding(
        { action: "set", enabled: true, catch_all_target_id: null },
        { endpoint: ENDPOINT, fetch, now }
      )
    ).resolves.toEqual({ kind: "refused", reason: "mx_other" })
  })

  it("is unavailable when unconfigured, unreachable or of another shape", async () => {
    await expect(emailForwardingView({ endpoint: null })).resolves.toEqual({ kind: "unavailable" })
    const down = (() => Promise.reject(new Error("down"))) as never
    await expect(emailForwardingView({ endpoint: ENDPOINT, fetch: down, now })).resolves.toEqual({
      kind: "unavailable",
    })
    const odd = controlPlane(() => json({ forwarding: { domain: 1 } }, 200))
    await expect(
      emailForwardingView({ endpoint: ENDPOINT, fetch: odd.fetch, now })
    ).resolves.toEqual({ kind: "unavailable" })
    const unknown = controlPlane(() => json({ message: "something.else" }, 409))
    await expect(
      emailForwardingView({ endpoint: ENDPOINT, fetch: unknown.fetch, now })
    ).resolves.toEqual({ kind: "unavailable" })
  })
})
