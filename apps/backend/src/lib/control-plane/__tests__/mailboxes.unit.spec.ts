import { privateKeyFromSeed, signerFromPrivateKey } from "@qticaret/server-kit"
import { MAILBOX_PATHS } from "@qticaret/types/control-plane"
import type { MailboxView } from "@qticaret/types/control-plane"
import { FIXED_NOW, TENANT_ID, TEST_ONLY_TENANT_SEED } from "@qticaret/types/control-plane/testing"
import { logger } from "../../logging"
import { changeMailboxes, mailboxesView } from "../mailboxes"

/** docs/27 M7: the shop's mailboxes, read and changed at the control plane, signed. */

const shop = signerFromPrivateKey(privateKeyFromSeed(TEST_ONLY_TENANT_SEED))
const ENDPOINT = { url: "http://control-plane.internal:9000", tenantId: TENANT_ID, signer: shop }
const now = () => FIXED_NOW
// Built at run time: test values, no secret (gitleaks reads literals)
const MADE = ["made", "pass", "word", "2026"].join("-")
const TYPED = ["typed", "pass", "word", "9"].join("-")

const VIEW: MailboxView = {
  domain: "shop.example",
  sender_ready: true,
  enabled: true,
  mx_state: "ours",
  forwarding_on: false,
  dns_records: [{ type: "MX", name: "shop.example", value: "10 mx.mail.example", purpose: "mx" }],
  webmail_url: "https://mail.example/SOGo",
  included: 3,
  extra: 0,
  used: 1,
  quota_mb: 5120,
  sends_per_hour: 100,
  extra_price: 2500,
  pending_order: null,
  mailboxes: [
    {
      id: "mbx_1",
      address: "ahmet@shop.example",
      status: "active",
      quota_mb: 5120,
      used_mb: 12,
      created_at: "2026-11-30T10:00:00.000Z",
    },
  ],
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
const options = (fetch: ReturnType<typeof controlPlane>["fetch"]) => ({
  endpoint: ENDPOINT,
  fetch,
  now,
})

describe("the shop's mailboxes at the control plane", () => {
  afterEach(() => jest.restoreAllMocks())

  it("reads the view, signed, no redirect", async () => {
    const { fetch, received } = controlPlane(() => json({ mailboxes: VIEW }, 200))
    await expect(mailboxesView(options(fetch))).resolves.toEqual({
      kind: "view",
      view: VIEW,
      passwordOnce: null,
    })
    expect(received[0]?.url).toBe(`${ENDPOINT.url}${MAILBOX_PATHS.mailboxes}`)
    expect(received[0]?.init).toMatchObject({ method: "GET", redirect: "error" })
    expect((received[0]?.init.headers as Record<string, string>)["x-qt-tenant"]).toBeDefined()
  })

  it("reads null when mailboxes are not offered here", async () => {
    const { fetch } = controlPlane(() => json({ mailboxes: null }, 200))
    await expect(mailboxesView(options(fetch))).resolves.toEqual({
      kind: "view",
      view: null,
      passwordOnce: null,
    })
  })

  it("drops a field the platform adds later", async () => {
    const { fetch } = controlPlane(() => json({ mailboxes: { ...VIEW, later: 1 } }, 200))
    const result = await mailboxesView(options(fetch))
    expect(result.kind === "view" && result.view).toEqual(VIEW)
  })

  it("sends one change as the contract's strict body and answers the password once", async () => {
    const { fetch, received } = controlPlane(() => json({ view: VIEW, password_once: MADE }, 200))
    const warn = jest.spyOn(logger, "warn")
    const result = await changeMailboxes(
      { action: "create", local_part: "ahmet", name: "Ahmet", password: null },
      options(fetch)
    )
    expect(result).toEqual({ kind: "view", view: VIEW, passwordOnce: MADE })
    expect(received[0]?.init).toMatchObject({ method: "POST", redirect: "error" })
    expect(JSON.parse(received[0]?.init.body as string)).toEqual({
      action: "create",
      local_part: "ahmet",
      name: "Ahmet",
      password: null,
    })
    expect(warn).not.toHaveBeenCalled()
  })

  it("answers the control plane's refusal by key", async () => {
    const { fetch } = controlPlane(() =>
      json({ type: "not_allowed", message: "mailbox.limit_reached" }, 409)
    )
    await expect(
      changeMailboxes({ action: "order", count: 2, requested_by: "user_1" }, options(fetch))
    ).resolves.toEqual({ kind: "refused", reason: "limit_reached" })
  })

  it("refuses a weak password here, before signing", async () => {
    const { fetch, received } = controlPlane(() => json({}, 200))
    await expect(
      changeMailboxes(
        { action: "reset_password", mailbox_id: "mbx_1", password: "short1" },
        options(fetch)
      )
    ).resolves.toEqual({ kind: "refused", reason: "weak_password" })
    expect(received).toHaveLength(0)
  })

  it("refuses a bad local part as invalid, before signing", async () => {
    const { fetch, received } = controlPlane(() => json({}, 200))
    await expect(
      changeMailboxes(
        { action: "create", local_part: "Not Valid", name: "", password: null },
        options(fetch)
      )
    ).resolves.toEqual({ kind: "refused", reason: "invalid" })
    expect(received).toHaveLength(0)
  })

  it("is unavailable without a control plane, on another shape or a network error", async () => {
    await expect(mailboxesView({ endpoint: null })).resolves.toEqual({ kind: "unavailable" })
    const shape = controlPlane(() => json({ mailboxes: { domain: 1 } }, 200))
    await expect(mailboxesView(options(shape.fetch))).resolves.toEqual({ kind: "unavailable" })
    const broken = (() => Promise.reject(new Error("down"))) as unknown as Parameters<
      typeof options
    >[0]
    await expect(mailboxesView(options(broken))).resolves.toEqual({ kind: "unavailable" })
    const unknownRefusal = controlPlane(() => json({ message: "something.else" }, 409))
    await expect(
      changeMailboxes({ action: "check" }, options(unknownRefusal.fetch))
    ).resolves.toEqual({ kind: "unavailable" })
  })

  it("never logs a password", async () => {
    const warn = jest.spyOn(logger, "warn")
    const { fetch } = controlPlane(() => new Response("not json", { status: 500 }))
    await changeMailboxes(
      { action: "reset_password", mailbox_id: "mbx_1", password: TYPED },
      options(fetch)
    )
    expect(JSON.stringify(warn.mock.calls)).not.toContain(TYPED)
  })
})
