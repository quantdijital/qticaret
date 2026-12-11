import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { SHOP_CHANNEL, createShopChannel, showOpenAppPush } from "./app-push-display"

const env = vi.hoisted(() => ({ platform: "android", active: true }))
const messaging = vi.hoisted(() => ({ createChannel: vi.fn() }))
const local = vi.hoisted(() => ({ schedule: vi.fn() }))

vi.mock("@/features/native/platform", () => ({ nativePlatform: () => env.platform }))
vi.mock("@capacitor-firebase/messaging", () => ({
  FirebaseMessaging: messaging,
  Importance: { Min: 1, Low: 2, Default: 3, High: 4, Max: 5 },
}))
vi.mock("@capacitor/local-notifications", () => ({ LocalNotifications: local }))
vi.mock("@capacitor/app", () => ({
  App: { getState: () => Promise.resolve({ isActive: env.active }) },
}))
const held = vi.hoisted(() => ({
  record: null as null | { user_id: string; device_id: string; token: string; forgotten?: boolean },
}))
vi.mock("./app-device", () => ({ readAppDevice: () => Promise.resolve(held.record) }))

const PUSH = { title: "Yeni sipariş", body: "#1001 · 1.250 TL", data: { url: "/orders/order_1" } }

describe("the shop's Android channel", () => {
  beforeEach(() => {
    env.platform = "android"
    messaging.createChannel.mockReset().mockResolvedValue(undefined)
  })

  it("is made as the app starts: shop_alerts, high importance, named in Turkish", async () => {
    await createShopChannel()
    expect(messaging.createChannel).toHaveBeenCalledWith({
      id: "shop_alerts",
      name: "Mağaza bildirimleri",
      description: expect.any(String) as string,
      importance: 4,
    })
  })

  it("is not made on iPhone, and a refusal stays quiet", async () => {
    env.platform = "ios"
    await createShopChannel()
    expect(messaging.createChannel).not.toHaveBeenCalled()
    env.platform = "android"
    messaging.createChannel.mockRejectedValue(new Error("no channels before Android 8"))
    await expect(createShopChannel()).resolves.toBeUndefined()
  })
})

describe("a push while the app is open", () => {
  beforeEach(() => {
    env.platform = "android"
    env.active = true
    held.record = { user_id: "user_1", device_id: "spd_1", token: "t" }
    local.schedule.mockReset().mockResolvedValue({ notifications: [] })
  })

  // Security review of PR #758, D2: a token not yet dropped may still bring a left member's push
  it("shows nothing when push is not on here, or its member left", async () => {
    held.record = null
    await showOpenAppPush(PUSH)
    held.record = { user_id: "user_1", device_id: "spd_1", token: "t", forgotten: true }
    await showOpenAppPush(PUSH)
    expect(local.schedule).not.toHaveBeenCalled()
  })

  it("shows on Android as a local notification on the shop's channel, its page kept", async () => {
    await showOpenAppPush(PUSH)
    expect(local.schedule).toHaveBeenCalledTimes(1)
    const [{ notifications }] = local.schedule.mock.calls[0] as [
      { notifications: { id: number }[] },
    ]
    expect(notifications).toEqual([
      {
        id: expect.any(Number) as number,
        title: PUSH.title,
        body: PUSH.body,
        channelId: SHOP_CHANNEL,
        extra: { url: "/orders/order_1" },
      },
    ])
    const id = notifications[0]?.id ?? 0
    expect(Number.isInteger(id) && id > 0 && id < 2 ** 31).toBe(true)
  })

  it("gives each push its own id, none replacing another", async () => {
    await showOpenAppPush(PUSH)
    await showOpenAppPush(PUSH)
    const ids = local.schedule.mock.calls.map(
      (call) => (call[0] as { notifications: { id: number }[] }).notifications[0]?.id
    )
    expect(new Set(ids).size).toBe(2)
  })

  it("keeps a panel path only for the tap", async () => {
    await showOpenAppPush({ ...PUSH, data: { url: "https://evil.example/" } })
    expect(local.schedule).toHaveBeenCalledWith({
      notifications: [expect.objectContaining({ extra: { url: "/" } })],
    })
  })

  it("never shows twice: not in the background (the phone shows it), nor on iPhone", async () => {
    env.active = false
    await showOpenAppPush(PUSH)
    env.active = true
    env.platform = "ios"
    await showOpenAppPush(PUSH)
    expect(local.schedule).not.toHaveBeenCalled()
  })

  it("shows nothing without a title or line, and stays quiet when refused", async () => {
    await showOpenAppPush({ data: { url: "/orders" } })
    expect(local.schedule).not.toHaveBeenCalled()
    local.schedule.mockRejectedValue(new Error("permission"))
    await expect(showOpenAppPush(PUSH)).resolves.toBeUndefined()
  })
})
