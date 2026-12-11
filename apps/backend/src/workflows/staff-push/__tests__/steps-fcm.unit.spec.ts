import webpush from "web-push"
import { sendFcm } from "../../../lib/clients/fcm"
import { logger } from "../../../lib/logging"
import { FCM_ENV, FCM_TOKEN } from "../../../lib/staff-push/__tests__/fcm-fixtures"
import type { StaffPushDeviceRow } from "../../../modules/staff-push/service"
import { planFeedPush } from "../send-feed-push"
import { changesOf, sendPushes } from "../steps"

jest.mock("web-push", () => ({ __esModule: true, default: { sendNotification: jest.fn() } }))
jest.mock("../../../lib/clients/fcm", () => ({ sendFcm: jest.fn() }))
// The shop does not require staff 2FA here (mfa-gate.unit.spec.ts covers when it does)
jest.mock("../mfa-gate", () => ({ mfaEnrolledOf: jest.fn(() => Promise.resolve(null)) }))

const sendNotification = webpush.sendNotification as jest.MockedFunction<
  typeof webpush.sendNotification
>
const fcmSend = sendFcm as jest.MockedFunction<typeof sendFcm>

const VAPID_ENV = {
  STAFF_PUSH_VAPID_PUBLIC_KEY: "B" + "A".repeat(86),
  STAFF_PUSH_VAPID_PRIVATE_KEY: "C".repeat(43),
  STAFF_PUSH_VAPID_SUBJECT: "mailto:ops@example.com",
}
const SUBSCRIPTION = {
  endpoint: "https://fcm.googleapis.com/fcm/send/device-1",
  keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) },
}
const PAYLOAD = { title: "t", body: "b", url: "/notifications", tag: "x" }

const setEnv = (values: Record<string, string>, on: boolean) => {
  for (const [name, value] of Object.entries(values)) {
    if (on) {
      process.env[name] = value
    } else {
      Reflect.deleteProperty(process.env, name)
    }
  }
}

beforeEach(() => {
  sendNotification.mockReset()
  fcmSend.mockReset()
})
afterEach(() => {
  setEnv(VAPID_ENV, false)
  setEnv(FCM_ENV, false)
  jest.restoreAllMocks()
})

function containerFor(rows: { id: string; kind: "web" | "fcm"; sealed: string }[]) {
  const service = {
    listStaffPushDevices: jest.fn(() => Promise.resolve(rows)),
    subscriptionOf: (row: { sealed: string }) => (row.sealed === "web" ? SUBSCRIPTION : null),
    fcmTokenOf: (row: { sealed: string }) =>
      row.sealed === "app" ? { token: FCM_TOKEN, platform: "ios" as const } : null,
  }
  return { resolve: () => service }
}

const ROWS = [
  { id: "dev_web", kind: "web" as const, sealed: "web" },
  { id: "dev_app", kind: "fcm" as const, sealed: "app" },
  { id: "dev_app_stale", kind: "fcm" as const, sealed: "stale" },
]
const SENDS = ROWS.map((row) => ({ device_id: row.id, payload: PAYLOAD }))

describe("sendPushes with app devices (adr/0094 §9)", () => {
  it("sends a browser's by web push and an app's by FCM, an unopened token counting as gone", async () => {
    setEnv(VAPID_ENV, true)
    setEnv(FCM_ENV, true)
    sendNotification.mockResolvedValue({ statusCode: 201, body: "", headers: {} })
    fcmSend.mockResolvedValue({ outcome: "sent", backOff: false })

    await expect(sendPushes(containerFor(ROWS), SENDS)).resolves.toEqual([
      { device_id: "dev_web", outcome: "sent" },
      { device_id: "dev_app", outcome: "sent" },
      { device_id: "dev_app_stale", outcome: "gone" },
    ])
    expect(sendNotification).toHaveBeenCalledTimes(1)
    expect(fcmSend).toHaveBeenCalledTimes(1)
    expect(fcmSend.mock.calls[0]?.[1]).toBe(FCM_TOKEN)
    expect(fcmSend.mock.calls[0]?.[2]).toEqual(PAYLOAD)
  })

  it("leaves an app's device alone while FCM is off here, a browser's while VAPID is", async () => {
    setEnv(VAPID_ENV, true)
    sendNotification.mockResolvedValue({ statusCode: 201, body: "", headers: {} })
    await expect(sendPushes(containerFor(ROWS), SENDS)).resolves.toEqual([
      { device_id: "dev_web", outcome: "sent" },
    ])
    expect(fcmSend).not.toHaveBeenCalled()

    setEnv(VAPID_ENV, false)
    setEnv(FCM_ENV, true)
    fcmSend.mockResolvedValue({ outcome: "sent", backOff: false })
    await expect(sendPushes(containerFor(ROWS), SENDS)).resolves.toEqual([
      { device_id: "dev_app", outcome: "sent" },
      { device_id: "dev_app_stale", outcome: "gone" },
    ])
    expect(sendNotification).toHaveBeenCalledTimes(1)
  })
})

describe("sendPushes when FCM asks to wait (security review L1)", () => {
  it("sends a device's pushes in turn and skips the rest of the round after a back-off", async () => {
    setEnv(FCM_ENV, true)
    fcmSend.mockResolvedValueOnce({ outcome: "unsent", backOff: true })
    const rows = [{ id: "dev_app", kind: "fcm" as const, sealed: "app" }]
    const sends = [1, 2, 3].map(() => ({ device_id: "dev_app", payload: PAYLOAD }))
    await expect(sendPushes(containerFor(rows), sends)).resolves.toEqual([
      { device_id: "dev_app", outcome: "unsent" },
      { device_id: "dev_app", outcome: "unsent" },
      { device_id: "dev_app", outcome: "unsent" },
    ])
    expect(fcmSend).toHaveBeenCalledTimes(1)
  })

  it("keeps sending to a device FCM did not ask to wait for", async () => {
    setEnv(FCM_ENV, true)
    fcmSend
      .mockResolvedValueOnce({ outcome: "unsent", backOff: false })
      .mockResolvedValueOnce({ outcome: "sent", backOff: false })
    const rows = [{ id: "dev_app", kind: "fcm" as const, sealed: "app" }]
    const sends = [1, 2].map(() => ({ device_id: "dev_app", payload: PAYLOAD }))
    await expect(sendPushes(containerFor(rows), sends)).resolves.toEqual([
      { device_id: "dev_app", outcome: "unsent" },
      { device_id: "dev_app", outcome: "sent" },
    ])
  })
})

describe("changesOf", () => {
  const row: StaffPushDeviceRow = {
    id: "dev_app",
    user_id: "user_1",
    kind: "fcm",
    endpoint_hash: "h",
    sealed: "s",
    label: "iPhone",
    groups: ["orders"],
    last_seen_at: new Date(0),
    registered_at: new Date(0),
    failure_count: 3,
  }

  it("learns nothing of a device from an unsent push (this server's own fault)", () => {
    expect(changesOf([{ device_id: "dev_app", outcome: "unsent" }], [row])).toEqual([])
  })

  it("counts one failure a round at most, however many pushes failed (L1)", () => {
    const failed = [1, 2, 3].map(() => ({ device_id: "dev_app", outcome: "failed" as const }))
    expect(changesOf(failed, [row])).toEqual([
      { id: "dev_app", action: "update", failure_count: 4 },
    ])
  })
})

describe("planFeedPush", () => {
  it("plans for nothing, reading nothing, while both kinds are off", async () => {
    const info = jest.spyOn(logger, "info").mockImplementation(() => undefined)
    const container = { resolve: jest.fn() }
    await expect(planFeedPush(container, ["noti_1"])).resolves.toEqual([])
    expect(container.resolve).not.toHaveBeenCalled()
    expect(info.mock.calls.map((call) => (call[0] as { event: string }).event)).toEqual(
      expect.arrayContaining(["staff_push.fcm_off"])
    )
  })

  it("reads the devices with their kind and skips an app's while FCM is off", async () => {
    setEnv(VAPID_ENV, true)
    jest.spyOn(logger, "info").mockImplementation(() => undefined)
    const list = jest.fn(() =>
      Promise.resolve([
        { id: "dev_web", user_id: "user_1", groups: ["orders"], kind: "web" },
        { id: "dev_app", user_id: "user_1", groups: ["orders"], kind: "fcm" },
      ])
    )
    const feed = [{ id: "noti_1", trigger_type: "orders.placed", receiver_id: "user_1", data: {} }]
    const resolve = jest.fn((name: string) => {
      if (name === "staff_push") {
        return { listStaffPushDevices: list }
      }
      if (name === "notification") {
        return { listNotifications: () => Promise.resolve(feed) }
      }
      if (name === "staff_roles") {
        return { rolesOf: () => Promise.resolve(new Map([["user_1", "owner"]])) }
      }
      throw new Error(`unexpected ${name}`)
    })
    const plan = await planFeedPush({ resolve }, ["noti_1"])
    expect(plan.map((send) => send.device_id)).toEqual(["dev_web"])
    expect(list.mock.calls[0]).toEqual([
      {},
      expect.objectContaining({ select: ["id", "user_id", "groups", "kind"] }),
    ])
  })
})
