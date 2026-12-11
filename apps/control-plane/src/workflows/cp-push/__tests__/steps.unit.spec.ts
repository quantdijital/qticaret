import webpush from "web-push"
import { openSubscription } from "../../../lib/cp-push/seal"
import type { CpPushDeviceRow } from "../../../modules/cp-push/service"
import { MAX_FAILURES, changesOf, sendPushes } from "../steps"

/**
 * Sending and what it learnt (adr/0094 Ek 2026-12-11): a push service's
 * 404/410 drops the device, five failures in a row drop it, a reached one
 * forgets its failures; with no VAPID pair nothing is read or sent.
 */

jest.mock("web-push", () => ({ __esModule: true, default: { sendNotification: jest.fn() } }))
// The seal is lib/cp-push/seal.ts's concern (master key, CP_HASH_KEY): here it opens by name
jest.mock("../../../lib/cp-push/seal", () => ({ openSubscription: jest.fn() }))

const sendNotification = webpush.sendNotification as jest.MockedFunction<
  typeof webpush.sendNotification
>
const open = openSubscription as jest.MockedFunction<typeof openSubscription>

// Shapes only, not a real key pair
const VAPID_ENV = {
  CP_PUSH_VAPID_PUBLIC_KEY: "B" + "A".repeat(86),
  CP_PUSH_VAPID_PRIVATE_KEY: "C".repeat(43),
  CP_PUSH_VAPID_SUBJECT: "mailto:ops@example.com",
}
const SECRET_PATH = "fcm/send/device-token-secret"
const SUBSCRIPTION = {
  endpoint: `https://fcm.googleapis.com/${SECRET_PATH}`,
  keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) },
}
const PAYLOAD = { title: "t", body: "b", url: "/shops/ten_1", tag: "shop.unhealthy:ten_1" }

const statusError = (statusCode: number) =>
  Object.assign(new Error(`Received unexpected response code ${String(statusCode)}`), {
    statusCode,
  })

const withVapid = (on: boolean) => {
  for (const [name, value] of Object.entries(VAPID_ENV)) {
    if (on) {
      process.env[name] = value
    } else {
      Reflect.deleteProperty(process.env, name)
    }
  }
}

const logger = { warn: jest.fn(), info: jest.fn() }

/** A container whose push module lists these rows; a sealed value opens as its own name says. */
function containerFor(rows: { id: string; user_id: string; sealed: string }[]) {
  const service = { listCpPushDevices: jest.fn(() => Promise.resolve(rows)) }
  const resolve = jest.fn((key: string) => (key === "logger" ? logger : service))
  return { container: { resolve }, service }
}

beforeEach(() => {
  sendNotification.mockReset()
  open.mockReset()
  open.mockImplementation((_user, sealed) =>
    Promise.resolve(sealed === "ok" ? SUBSCRIPTION : sealed === "odd" ? oddSubscription : null)
  )
  logger.warn.mockReset()
})
afterEach(() => {
  withVapid(false)
})

const oddSubscription = {
  ...SUBSCRIPTION,
  endpoint: "https://fcm.googleapis.com\t.evil.com/fcm/send/abc",
}

describe("changesOf", () => {
  const row = (
    id: string,
    failure_count: number
  ): Pick<CpPushDeviceRow, "id" | "failure_count"> => ({
    id,
    failure_count,
  })

  it("deletes a gone device, forgets a reached one's failures, counts a failing one", () => {
    const changes = changesOf(
      [
        { device_id: "dev_gone", outcome: "gone" },
        { device_id: "dev_ok", outcome: "sent" },
        { device_id: "dev_bad", outcome: "failed" },
      ],
      [row("dev_gone", 0), row("dev_ok", 3), row("dev_bad", 1), row("dev_untouched", 2)]
    )
    expect(changes).toEqual([
      { id: "dev_gone", action: "delete" },
      { id: "dev_ok", action: "update", failure_count: 0, last_seen_at: expect.any(Date) as Date },
      { id: "dev_bad", action: "update", failure_count: 2 },
    ])
  })

  it("lets gone win over sent, and sent over failed, for one device", () => {
    expect(
      changesOf(
        [
          { device_id: "dev_1", outcome: "sent" },
          { device_id: "dev_1", outcome: "gone" },
        ],
        [row("dev_1", 0)]
      )
    ).toEqual([{ id: "dev_1", action: "delete" }])
    expect(
      changesOf(
        [
          { device_id: "dev_1", outcome: "failed" },
          { device_id: "dev_1", outcome: "sent" },
        ],
        [row("dev_1", 4)]
      )
    ).toEqual([
      { id: "dev_1", action: "update", failure_count: 0, last_seen_at: expect.any(Date) as Date },
    ])
  })

  it(`drops a device at ${String(MAX_FAILURES)} failures in a row`, () => {
    expect(MAX_FAILURES).toBe(5)
    expect(
      changesOf([{ device_id: "dev_1", outcome: "failed" }], [row("dev_1", MAX_FAILURES - 2)])
    ).toEqual([{ id: "dev_1", action: "update", failure_count: MAX_FAILURES - 1 }])
    expect(
      changesOf([{ device_id: "dev_1", outcome: "failed" }], [row("dev_1", MAX_FAILURES - 1)])
    ).toEqual([{ id: "dev_1", action: "delete" }])
    // Two failures in one round count twice
    expect(
      changesOf(
        [
          { device_id: "dev_1", outcome: "failed" },
          { device_id: "dev_1", outcome: "failed" },
        ],
        [row("dev_1", MAX_FAILURES - 2)]
      )
    ).toEqual([{ id: "dev_1", action: "delete" }])
  })
})

describe("sendPushes", () => {
  it("with no VAPID pair reads and sends nothing", async () => {
    withVapid(false)
    const { container } = containerFor([{ id: "dev_1", user_id: "u_1", sealed: "ok" }])
    await expect(
      sendPushes(container, [{ device_id: "dev_1", payload: PAYLOAD }])
    ).resolves.toEqual([])
    expect(container.resolve).not.toHaveBeenCalled()
    expect(sendNotification).not.toHaveBeenCalled()
  })

  it("with nothing to send reads nothing", async () => {
    withVapid(true)
    const { container } = containerFor([])
    await expect(sendPushes(container, [])).resolves.toEqual([])
    expect(container.resolve).not.toHaveBeenCalled()
  })

  it("sends to each device found, a seal that no longer opens counting as gone", async () => {
    withVapid(true)
    sendNotification.mockResolvedValue({ statusCode: 201, body: "", headers: {} })
    const { container, service } = containerFor([
      { id: "dev_ok", user_id: "u_1", sealed: "ok" },
      { id: "dev_stale", user_id: "u_1", sealed: "stale" },
    ])
    const results = await sendPushes(container, [
      { device_id: "dev_ok", payload: PAYLOAD },
      { device_id: "dev_stale", payload: PAYLOAD },
      // Removed meanwhile: nothing to send, nothing to record
      { device_id: "dev_removed", payload: PAYLOAD },
    ])
    expect(results).toEqual([
      { device_id: "dev_ok", outcome: "sent" },
      { device_id: "dev_stale", outcome: "gone" },
    ])
    expect(sendNotification).toHaveBeenCalledTimes(1)
    expect(sendNotification.mock.calls[0]?.[1]).toBe(JSON.stringify(PAYLOAD))
    // The seal is opened for the row's own member
    expect(open).toHaveBeenCalledWith("u_1", "ok")
    expect(service.listCpPushDevices).toHaveBeenCalledTimes(1)
  })

  it.each([404, 410])("reads a push service's %s as gone", async (status) => {
    withVapid(true)
    sendNotification.mockRejectedValue(statusError(status))
    const { container } = containerFor([{ id: "dev_1", user_id: "u_1", sealed: "ok" }])
    await expect(
      sendPushes(container, [{ device_id: "dev_1", payload: PAYLOAD }])
    ).resolves.toEqual([{ device_id: "dev_1", outcome: "gone" }])
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it("reads another status as failed, logging the host alone", async () => {
    withVapid(true)
    sendNotification.mockRejectedValue(statusError(500))
    const { container } = containerFor([{ id: "dev_1", user_id: "u_1", sealed: "ok" }])
    await expect(
      sendPushes(container, [{ device_id: "dev_1", payload: PAYLOAD }])
    ).resolves.toEqual([{ device_id: "dev_1", outcome: "failed" }])
    const logged = JSON.stringify(logger.warn.mock.calls)
    expect(logged).toContain("fcm.googleapis.com")
    expect(logged).not.toContain(SECRET_PATH)
  })

  it("never sends to a sealed address no longer taken", async () => {
    withVapid(true)
    const { container } = containerFor([{ id: "dev_odd", user_id: "u_1", sealed: "odd" }])
    await expect(
      sendPushes(container, [{ device_id: "dev_odd", payload: PAYLOAD }])
    ).resolves.toEqual([{ device_id: "dev_odd", outcome: "gone" }])
    expect(sendNotification).not.toHaveBeenCalled()
  })
})
