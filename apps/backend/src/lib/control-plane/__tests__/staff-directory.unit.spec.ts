import {
  MemoryNonceStore,
  privateKeyFromSeed,
  signerFromPrivateKey,
  verifySignedRequest,
} from "@qticaret/server-kit"
import { STAFF_DIRECTORY_MAX_EMAILS, staffDirectorySchema } from "@qticaret/types/control-plane"
import { FIXED_NOW, TENANT_ID, TEST_ONLY_TENANT_SEED } from "@qticaret/types/control-plane/testing"
import { logger } from "../../logging"
import {
  RETRY_DELAYS_MS,
  buildStaffDirectory,
  nextSentAt,
  readStaffEmails,
  sendStaffDirectory,
} from "../staff-directory"

/** adr/0094 Ek 2026-12-11 §5: the shop's staff e-mails to the control plane, signed. */

const PATH = "/tenant-api/v1/staff-directory"
const shop = signerFromPrivateKey(privateKeyFromSeed(TEST_ONLY_TENANT_SEED))
const ENDPOINT = { url: "http://cp.internal:9100", tenantId: TENANT_ID, signer: shop }
const noSleep = () => Promise.resolve()

const USERS = [
  { id: "user_1", email: "Owner@Shop.example " },
  { id: "user_2", email: "staff@shop.example" },
  // No role: refused at every request, so not staff
  { id: "user_3", email: "left@shop.example" },
]
const ROLES = new Map([
  ["user_1", "owner"],
  ["user_2", "editor"],
])

function containerWith(users: unknown[] | Error = USERS) {
  const services: Record<string, unknown> = {
    user: {
      listUsers: () => (users instanceof Error ? Promise.reject(users) : Promise.resolve(users)),
    },
    staff_roles: {
      rolesOf: (ids: string[]) =>
        Promise.resolve(new Map(ids.flatMap((id) => (ROLES.has(id) ? [[id, ROLES.get(id)]] : [])))),
    },
  }
  return { resolve: (key: string) => services[key] } as never
}

interface Sent {
  url: string
  init: RequestInit
}

function controlPlane(...answers: (Response | Error)[]) {
  const sent: Sent[] = []
  const fetch = (url: string, init: RequestInit) => {
    sent.push({ url, init })
    const answer = answers[Math.min(sent.length - 1, answers.length - 1)] ?? new Error("none")
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)
  }
  return { sent, fetch }
}

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status })
const outOfOrder = () => json({ type: "conflict", message: "staff_directory.out_of_order" }, 409)

describe("buildStaffDirectory", () => {
  it("sends each address once, trimmed and lower-cased, sorted, under the strict contract", () => {
    const sentAt = new Date(FIXED_NOW)
    const built = buildStaffDirectory(
      TENANT_ID,
      ["b@shop.example", " B@Shop.Example", "a@shop.example"],
      sentAt
    )
    expect(built).toEqual({
      report: {
        version: 1,
        tenant_id: TENANT_ID,
        sent_at: sentAt.toISOString(),
        emails: ["a@shop.example", "b@shop.example"],
      },
      dropped: 0,
      overflow: 0,
    })
    expect(staffDirectorySchema.safeParse(built.report).success).toBe(true)
  })

  it("leaves out what the contract would refuse, and what is past its cap, counted", () => {
    const many = Array.from(
      { length: STAFF_DIRECTORY_MAX_EMAILS + 3 },
      (_, i) => `s${String(i)}@shop.example`
    )
    const built = buildStaffDirectory(TENANT_ID, [...many, "not-an-address"], new Date(FIXED_NOW))
    expect(built.report.emails).toHaveLength(STAFF_DIRECTORY_MAX_EMAILS)
    expect(built).toMatchObject({ dropped: 1, overflow: 3 })
  })

  it("an empty staff is an empty set, still a report", () => {
    expect(buildStaffDirectory(TENANT_ID, [], new Date(FIXED_NOW)).report.emails).toEqual([])
  })
})

describe("nextSentAt", () => {
  it("never goes back or repeats within the process", () => {
    const first = nextSentAt(FIXED_NOW + 10_000).getTime()
    expect(nextSentAt(FIXED_NOW + 10_000).getTime()).toBeGreaterThan(first)
    // A clock stepped back still yields a later time
    expect(nextSentAt(FIXED_NOW).getTime()).toBeGreaterThan(first)
  })
})

describe("readStaffEmails", () => {
  it("lists the users that hold a role", async () => {
    await expect(readStaffEmails(containerWith())).resolves.toEqual([
      "Owner@Shop.example ",
      "staff@shop.example",
    ])
  })
})

describe("sendStaffDirectory", () => {
  let logs: jest.SpyInstance[]
  beforeEach(() => {
    logs = (["info", "warn", "error"] as const).map((level) =>
      jest.spyOn(logger, level).mockImplementation(() => undefined)
    )
  })
  afterEach(() => {
    jest.restoreAllMocks()
  })
  const logged = () => JSON.stringify(logs.flatMap((spy) => spy.mock.calls as unknown[]))

  it("does nothing unconfigured (a developer's machine)", async () => {
    const { sent, fetch } = controlPlane(json({ stored: true }, 200))
    await expect(sendStaffDirectory(containerWith(), { endpoint: null, fetch })).resolves.toEqual({
      outcome: "not_configured",
    })
    expect(sent).toHaveLength(0)
  })

  it("puts the set once, signed over its exact bytes, following no redirect", async () => {
    const { sent, fetch } = controlPlane(json({ stored: true }, 200))
    await expect(
      sendStaffDirectory(containerWith(), { endpoint: ENDPOINT, fetch, sleep: noSleep })
    ).resolves.toEqual({ outcome: "sent" })
    expect(sent).toHaveLength(1)
    const [{ url, init }] = sent as [Sent]
    expect(url).toBe(`${ENDPOINT.url}${PATH}`)
    expect(init).toMatchObject({ method: "PUT", redirect: "error" })
    expect(init.signal).toBeInstanceOf(AbortSignal)
    const body = init.body as string
    expect(staffDirectorySchema.parse(JSON.parse(body))).toMatchObject({
      tenant_id: TENANT_ID,
      emails: ["owner@shop.example", "staff@shop.example"],
    })
    const verified = await verifySignedRequest(
      { method: "PUT", path: PATH, headers: init.headers as Record<string, string>, body },
      {
        publicKey: (kid, tenant) =>
          kid === shop.kid && tenant === TENANT_ID ? shop.privateKey : undefined,
        nonces: new MemoryNonceStore(),
      }
    )
    expect(verified).toMatchObject({ ok: true, tenantId: TENANT_ID })
  })

  it("takes a 409 out_of_order as superseded: a later set is already held, nothing retried", async () => {
    const { sent, fetch } = controlPlane(outOfOrder())
    await expect(
      sendStaffDirectory(containerWith(), { endpoint: ENDPOINT, fetch, sleep: noSleep })
    ).resolves.toEqual({ outcome: "superseded" })
    expect(sent).toHaveLength(1)
  })

  it("does not retry a refusal", async () => {
    const { sent, fetch } = controlPlane(
      json({ type: "invalid_data", message: "staff_directory.invalid" }, 400)
    )
    await expect(
      sendStaffDirectory(containerWith(), { endpoint: ENDPOINT, fetch, sleep: noSleep })
    ).resolves.toEqual({ outcome: "refused", status: 400 })
    expect(sent).toHaveLength(1)
  })

  it("does not retry a 429: asked to slow down, the next report sends it (PR #737 review M2)", async () => {
    const sleep = jest.fn<Promise<void>, [number]>(noSleep)
    const { sent, fetch } = controlPlane(
      json({ type: "too_many_requests", message: "rate_limited" }, 429),
      json({ stored: true }, 200)
    )
    await expect(
      sendStaffDirectory(containerWith(), { endpoint: ENDPOINT, fetch, sleep })
    ).resolves.toEqual({ outcome: "refused", status: 429 })
    expect(sent).toHaveLength(1)
    expect(sleep).not.toHaveBeenCalled()
  })

  it("retries an unreachable control plane or a 5xx, each attempt with its own nonce", async () => {
    const sleep = jest.fn<Promise<void>, [number]>(noSleep)
    const { sent, fetch } = controlPlane(
      new Error("connect ECONNREFUSED"),
      json({}, 503),
      json({ stored: true }, 200)
    )
    await expect(
      sendStaffDirectory(containerWith(), { endpoint: ENDPOINT, fetch, sleep })
    ).resolves.toEqual({ outcome: "sent" })
    expect(sent).toHaveLength(3)
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([...RETRY_DELAYS_MS])
    const nonces = sent.map(({ init }) => (init.headers as Record<string, string>)["x-qt-nonce"])
    expect(new Set(nonces).size).toBe(3)
    // The same read, the same time on every attempt
    expect(new Set(sent.map(({ init }) => init.body)).size).toBe(1)
  })

  it("gives up after the last attempt", async () => {
    const { sent, fetch } = controlPlane(new Error("timeout"))
    await expect(
      sendStaffDirectory(containerWith(), { endpoint: ENDPOINT, fetch, sleep: noSleep })
    ).resolves.toEqual({ outcome: "unreachable" })
    expect(sent).toHaveLength(RETRY_DELAYS_MS.length + 1)
  })

  it("sends nothing when the staff cannot be read", async () => {
    const { sent, fetch } = controlPlane(json({ stored: true }, 200))
    await expect(
      sendStaffDirectory(containerWith(new Error("db down")), { endpoint: ENDPOINT, fetch })
    ).resolves.toEqual({ outcome: "read_failed" })
    expect(sent).toHaveLength(0)
  })

  it("never writes an address to the log, whatever the outcome", async () => {
    const withBad = [...USERS, { id: "user_1", email: "not-an-address" }]
    for (const answer of [
      json({ stored: true }, 200),
      outOfOrder(),
      json({ message: "staff_directory.invalid" }, 400),
      new Error("connect ECONNREFUSED"),
    ]) {
      const { fetch } = controlPlane(answer)
      await sendStaffDirectory(containerWith(withBad), {
        endpoint: ENDPOINT,
        fetch,
        sleep: noSleep,
      })
    }
    expect(logs.some((spy) => spy.mock.calls.length > 0)).toBe(true)
    expect(logged()).not.toMatch(/@|shop\.example|not-an-address/i)
  })
})
