import webpush from "web-push"
import { sendWebPush } from "../../../lib/clients/web-push"
import { logger } from "../../../lib/logging"
import type { StaffPushDeviceRow } from "../../../modules/staff-push/service"
import { planFeedPush } from "../send-feed-push"
import { MAX_FAILURES, changesOf, sendPushes } from "../steps"

jest.mock("web-push", () => ({ __esModule: true, default: { sendNotification: jest.fn() } }))

const sendNotification = webpush.sendNotification as jest.MockedFunction<
  typeof webpush.sendNotification
>

// Shapes only, not a real key pair
const VAPID_ENV = {
  STAFF_PUSH_VAPID_PUBLIC_KEY: "B" + "A".repeat(86),
  STAFF_PUSH_VAPID_PRIVATE_KEY: "C".repeat(43),
  STAFF_PUSH_VAPID_SUBJECT: "mailto:ops@example.com",
}
const VAPID = {
  subject: VAPID_ENV.STAFF_PUSH_VAPID_SUBJECT,
  publicKey: VAPID_ENV.STAFF_PUSH_VAPID_PUBLIC_KEY,
  privateKey: VAPID_ENV.STAFF_PUSH_VAPID_PRIVATE_KEY,
}
const SECRET_PATH = "fcm/send/device-token-secret"
const SUBSCRIPTION = {
  endpoint: `https://fcm.googleapis.com/${SECRET_PATH}`,
  keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) },
}
const PAYLOAD = { title: "t", body: "b", url: "/notifications", tag: "x" }

const statusError = (statusCode: number) =>
  Object.assign(new Error(`Received unexpected response code ${String(statusCode)}`), {
    statusCode,
    endpoint: SUBSCRIPTION.endpoint,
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

beforeEach(() => {
  sendNotification.mockReset()
})
afterEach(() => {
  withVapid(false)
  jest.restoreAllMocks()
})

describe("sendWebPush", () => {
  it("sends once with the key pair, a TTL and a timeout", async () => {
    sendNotification.mockResolvedValue({ statusCode: 201, body: "", headers: {} })
    await expect(sendWebPush(SUBSCRIPTION, "{}", VAPID)).resolves.toBe("sent")
    expect(sendNotification).toHaveBeenCalledTimes(1)
    expect(sendNotification.mock.calls[0]?.[2]).toMatchObject({
      vapidDetails: VAPID,
      TTL: 86_400,
      timeout: 10_000,
    })
  })

  it.each([404, 410])("reads %s as a subscription gone", async (status) => {
    sendNotification.mockRejectedValue(statusError(status))
    await expect(sendWebPush(SUBSCRIPTION, "{}", VAPID)).resolves.toBe("gone")
  })

  it("reads another status or a timeout as failed, logging the host alone", async () => {
    const warn = jest.spyOn(logger, "warn").mockImplementation(() => undefined)
    sendNotification.mockRejectedValueOnce(statusError(500))
    await expect(sendWebPush(SUBSCRIPTION, "{}", VAPID)).resolves.toBe("failed")
    sendNotification.mockRejectedValueOnce(new Error("Socket timeout"))
    await expect(sendWebPush(SUBSCRIPTION, "{}", VAPID)).resolves.toBe("failed")
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn.mock.calls[0]?.[0]).toMatchObject({
      event: "staff_push.send_failed",
      service: "fcm.googleapis.com",
      status: 500,
    })
    const logged = JSON.stringify(warn.mock.calls)
    expect(logged).not.toContain(SECRET_PATH)
    expect(logged).not.toContain(SUBSCRIPTION.keys.p256dh)
  })
})

describe("changesOf", () => {
  const row = (id: string, failure_count: number): StaffPushDeviceRow => ({
    id,
    user_id: "user_1",
    kind: "web",
    endpoint_hash: "h",
    sealed: "s",
    label: "Telefon",
    groups: ["orders"],
    last_seen_at: new Date(0),
    registered_at: new Date(0),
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

  it(`drops a device at ${String(MAX_FAILURES)} failures in a row`, () => {
    expect(MAX_FAILURES).toBe(5)
    expect(
      changesOf([{ device_id: "dev_1", outcome: "failed" }], [row("dev_1", MAX_FAILURES - 2)])
    ).toEqual([{ id: "dev_1", action: "update", failure_count: MAX_FAILURES - 1 }])
    expect(
      changesOf([{ device_id: "dev_1", outcome: "failed" }], [row("dev_1", MAX_FAILURES - 1)])
    ).toEqual([{ id: "dev_1", action: "delete" }])
  })
})

describe("with no VAPID keys push is off", () => {
  const container = {
    resolve: jest.fn(() => {
      throw new Error("nothing is read while push is off")
    }),
  }

  it("plans and sends nothing, reading nothing", async () => {
    withVapid(false)
    jest.spyOn(logger, "info").mockImplementation(() => undefined)
    await expect(planFeedPush(container, ["noti_1"])).resolves.toEqual([])
    await expect(
      sendPushes(container, [{ device_id: "dev_1", payload: PAYLOAD }])
    ).resolves.toEqual([])
    expect(container.resolve).not.toHaveBeenCalled()
    expect(sendNotification).not.toHaveBeenCalled()
  })
})

describe("sendPushes", () => {
  function containerFor(rows: { id: string; sealed: string }[]) {
    const service = {
      listStaffPushDevices: jest.fn(() => Promise.resolve(rows)),
      subscriptionOf: (row: { sealed: string }) => (row.sealed === "ok" ? SUBSCRIPTION : null),
    }
    return { resolve: () => service }
  }

  it("sends to each device found, a seal that no longer opens counting as gone", async () => {
    withVapid(true)
    sendNotification.mockResolvedValue({ statusCode: 201, body: "", headers: {} })
    const results = await sendPushes(
      containerFor([
        { id: "dev_ok", sealed: "ok" },
        { id: "dev_stale", sealed: "stale" },
      ]),
      [
        { device_id: "dev_ok", payload: PAYLOAD },
        { device_id: "dev_stale", payload: PAYLOAD },
        // Removed meanwhile: nothing to send, nothing to record
        { device_id: "dev_removed", payload: PAYLOAD },
      ]
    )
    expect(results).toEqual([
      { device_id: "dev_ok", outcome: "sent" },
      { device_id: "dev_stale", outcome: "gone" },
    ])
    expect(sendNotification).toHaveBeenCalledTimes(1)
    expect(sendNotification.mock.calls[0]?.[1]).toBe(JSON.stringify(PAYLOAD))
  })

  it("never sends to a sealed address no longer taken (security review B1)", async () => {
    withVapid(true)
    const service = {
      listStaffPushDevices: jest.fn(() => Promise.resolve([{ id: "dev_odd", sealed: "x" }])),
      subscriptionOf: () => ({
        ...SUBSCRIPTION,
        endpoint: "https://fcm.googleapis.com\t.evil.com/fcm/send/abc",
      }),
    }
    await expect(
      sendPushes({ resolve: () => service }, [{ device_id: "dev_odd", payload: PAYLOAD }])
    ).resolves.toEqual([{ device_id: "dev_odd", outcome: "gone" }])
    expect(sendNotification).not.toHaveBeenCalled()
  })
})
