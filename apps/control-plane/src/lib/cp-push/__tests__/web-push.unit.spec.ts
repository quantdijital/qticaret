import webpush from "web-push"
import { checkCpPushEnv, vapidOf } from "../vapid"
import { sendWebPush } from "../web-push"

jest.mock("web-push", () => ({ __esModule: true, default: { sendNotification: jest.fn() } }))

const sendNotification = webpush.sendNotification as jest.MockedFunction<
  typeof webpush.sendNotification
>

// Shapes only, not a real key pair
const VAPID = {
  subject: "mailto:ops@example.com",
  publicKey: "B" + "A".repeat(86),
  privateKey: "C".repeat(43),
}
const SECRET_PATH = "fcm/send/device-token-secret"
const SUBSCRIPTION = {
  endpoint: `https://fcm.googleapis.com/${SECRET_PATH}`,
  keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) },
}

const statusError = (statusCode: number) =>
  Object.assign(new Error(`Received unexpected response code ${String(statusCode)}`), {
    statusCode,
    endpoint: SUBSCRIPTION.endpoint,
  })

beforeEach(() => {
  sendNotification.mockReset()
})

describe("sendWebPush (adr/0094 Ek 2026-12-11)", () => {
  it("sends once with the key pair, a TTL, a timeout and high urgency", async () => {
    sendNotification.mockResolvedValue({ statusCode: 201, body: "", headers: {} })
    await expect(sendWebPush(SUBSCRIPTION, "{}", VAPID, jest.fn())).resolves.toBe("sent")
    expect(sendNotification).toHaveBeenCalledTimes(1)
    expect(sendNotification.mock.calls[0]?.[2]).toMatchObject({
      vapidDetails: VAPID,
      TTL: 86_400,
      timeout: 10_000,
      urgency: "high",
    })
  })

  it.each([404, 410])("reads %s as a subscription gone, quietly", async (status) => {
    const warn = jest.fn()
    sendNotification.mockRejectedValue(statusError(status))
    await expect(sendWebPush(SUBSCRIPTION, "{}", VAPID, warn)).resolves.toBe("gone")
    expect(warn).not.toHaveBeenCalled()
  })

  it("reads another status or a timeout as failed, logging the host alone", async () => {
    const warn = jest.fn()
    sendNotification.mockRejectedValueOnce(statusError(500))
    await expect(sendWebPush(SUBSCRIPTION, "{}", VAPID, warn)).resolves.toBe("failed")
    sendNotification.mockRejectedValueOnce(new Error("Socket timeout"))
    await expect(sendWebPush(SUBSCRIPTION, "{}", VAPID, warn)).resolves.toBe("failed")
    expect(warn).toHaveBeenCalledTimes(2)
    const lines = (warn.mock.calls as unknown[][]).map((call) => String(call[0])).join("\n")
    expect(lines).toContain("cp.push_send_failed")
    expect(lines).toContain("fcm.googleapis.com")
    expect(lines).not.toContain(SECRET_PATH)
    expect(lines).not.toContain(SUBSCRIPTION.keys.auth)
  })
})

describe("vapidOf and checkCpPushEnv", () => {
  const env = {
    CP_PUSH_VAPID_PUBLIC_KEY: VAPID.publicKey,
    CP_PUSH_VAPID_PRIVATE_KEY: VAPID.privateKey,
    CP_PUSH_VAPID_SUBJECT: VAPID.subject,
  }

  it("gives the pair when all three are well formed, else push is off", () => {
    expect(vapidOf(env)).toEqual(VAPID)
    expect(vapidOf({ ...env, CP_PUSH_VAPID_PRIVATE_KEY: "short" })).toBeNull()
    expect(vapidOf({ ...env, CP_PUSH_VAPID_SUBJECT: "http://example.com" })).toBeNull()
    expect(vapidOf({})).toBeNull()
  })

  it("never reads the shops' pair", () => {
    expect(
      vapidOf({
        STAFF_PUSH_VAPID_PUBLIC_KEY: VAPID.publicKey,
        STAFF_PUSH_VAPID_PRIVATE_KEY: VAPID.privateKey,
        STAFF_PUSH_VAPID_SUBJECT: VAPID.subject,
      })
    ).toBeNull()
  })

  it("asks for all three or none, naming the variables only", () => {
    const issues: string[] = []
    checkCpPushEnv({ CP_PUSH_VAPID_PUBLIC_KEY: VAPID.publicKey }, (path) => issues.push(path))
    expect(issues.sort()).toEqual(["CP_PUSH_VAPID_PRIVATE_KEY", "CP_PUSH_VAPID_SUBJECT"])
    const none: string[] = []
    checkCpPushEnv({}, (path) => none.push(path))
    expect(none).toEqual([])
  })
})
