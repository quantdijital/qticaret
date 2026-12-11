import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { MyPushDevices, PushDevice } from "@/features/push/api"
import { readThisDevice, writeThisDevice } from "@/features/push/this-device"
import { MyPushCard } from "./my-push-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/features/auth/api/me", () => ({ useCurrentUser: () => ({ id: "user_1" }) }))

const BASE = "/admin/staff/me/push-devices"
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc"
const KEYS = { p256dh: "B".repeat(87), auth: "A".repeat(22) }
const KEY = "B".repeat(87) // a fake VAPID public key: 65 bytes, base64url
const ANDROID =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"

const device = (over: Partial<PushDevice> = {}): PushDevice => ({
  id: "spd_1",
  kind: "web",
  label: "Android · Chrome",
  groups: ["orders", "stock"],
  last_seen_at: "2026-12-10T09:00:00.000Z",
  created_at: null,
  ...over,
})

const server = (over: Partial<MyPushDevices> = {}): MyPushDevices => ({
  enabled: true,
  public_key: KEY,
  fcm_enabled: false,
  groups: ["orders", "stock", "payments"],
  devices: [],
  ...over,
})

function answer(stored: MyPushDevices, refused?: Error) {
  fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
    if (url === BASE && !init?.method) {
      return Promise.resolve(stored)
    }
    if (url === BASE && init?.method === "POST") {
      return refused ? Promise.reject(refused) : Promise.resolve({ device: device() })
    }
    if (url.endsWith("/test")) {
      return Promise.resolve({ sent: true, outcome: "sent" })
    }
    return Promise.resolve({ device: device(), id: "spd_1", deleted: true })
  })
}

interface Browser {
  permission?: NotificationPermission
  asked?: NotificationPermission
  subscribed?: boolean
  agent?: string
}

/** A browser that can take push: its permission, its worker and subscription. */
function stubBrowser({
  permission = "default",
  asked = "granted",
  subscribed = false,
  agent = ANDROID,
}: Browser) {
  const subscription = {
    endpoint: ENDPOINT,
    options: { applicationServerKey: null },
    toJSON: () => ({ endpoint: ENDPOINT, expirationTime: null, keys: KEYS }),
    unsubscribe: vi.fn(() => Promise.resolve(true)),
  }
  let held = subscribed ? subscription : null
  const pushManager = {
    getSubscription: vi.fn(() => Promise.resolve(held)),
    subscribe: vi.fn(() => {
      held = subscription
      return Promise.resolve(subscription)
    }),
  }
  const registration = { pushManager }
  const notification = {
    permission,
    requestPermission: vi.fn(() => Promise.resolve(asked)),
  }
  vi.stubGlobal("Notification", notification)
  vi.stubGlobal("PushManager", Object)
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      getRegistration: vi.fn(() => Promise.resolve(registration)),
      register: vi.fn(() => Promise.resolve(registration)),
      ready: Promise.resolve(registration),
    },
  })
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: agent })
  return { notification, pushManager, subscription }
}

function renderCard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MyPushCard />
    </QueryClientProvider>
  )
}

describe("MyPushCard (adr/0094 §2, §4)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.mocked(toast.success).mockReset()
    vi.mocked(toast.error).mockReset()
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, "serviceWorker")
    Reflect.deleteProperty(navigator, "userAgent")
  })

  it("says so when this browser has no push", async () => {
    answer(server())
    renderCard()
    expect(await screen.findByText(/Bu tarayıcı anlık bildirimi desteklemiyor/)).toBeInTheDocument()
    expect(screen.queryByRole("switch")).not.toBeInTheDocument()
  })

  it("asks an iPhone to add the panel to its home screen first", async () => {
    answer(server())
    stubBrowser({ agent: IPHONE })
    renderCard()
    expect(await screen.findByText(/Paylaş › Ana Ekrana Ekle/)).toBeInTheDocument()
    expect(screen.queryByRole("switch")).not.toBeInTheDocument()
  })

  it("says push is off on this server", async () => {
    answer(server({ enabled: false, public_key: null }))
    stubBrowser({})
    renderCard()
    expect(await screen.findByText("Bu sunucuda anlık bildirim kapalı.")).toBeInTheDocument()
  })

  it("explains a blocked permission", async () => {
    answer(server())
    stubBrowser({ permission: "denied" })
    renderCard()
    expect(await screen.findByText(/bildirim izni engellenmiş/)).toBeInTheDocument()
  })

  it("asks the permission on the click, then saves this browser's subscription", async () => {
    const user = userEvent.setup()
    answer(server())
    const { notification, pushManager } = stubBrowser({})
    renderCard()
    const toggle = await screen.findByRole("switch", { name: "Bu cihazda bildirim al" })
    expect(notification.requestPermission).not.toHaveBeenCalled()
    await user.click(toggle)
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Bu cihazda bildirimler açıldı.")
    })
    expect(notification.requestPermission).toHaveBeenCalledTimes(1)
    expect(pushManager.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userVisibleOnly: true })
    )
    expect(fetchMock).toHaveBeenCalledWith(BASE, {
      method: "POST",
      body: {
        subscription: { endpoint: ENDPOINT, expirationTime: null, keys: KEYS },
        label: "Android · Chrome",
      },
    })
    expect(readThisDevice()).toEqual({ user_id: "user_1", device_id: "spd_1", endpoint: ENDPOINT })
  })

  // Security review (PR #734): no subscription is left behind without a record of whose it is
  it("drops the new subscription when the server does not save it", async () => {
    const user = userEvent.setup()
    answer(server(), Object.assign(new Error("Reddedildi."), { status: 400 }))
    const { pushManager, subscription } = stubBrowser({})
    renderCard()
    await user.click(await screen.findByRole("switch", { name: "Bu cihazda bildirim al" }))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Reddedildi.")
    })
    expect(pushManager.subscribe).toHaveBeenCalled()
    expect(subscription.unsubscribe).toHaveBeenCalled()
    expect(readThisDevice()).toBeNull()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("undoes the registration when this browser cannot keep whose device it is", async () => {
    const user = userEvent.setup()
    answer(server())
    const { subscription } = stubBrowser({})
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError")
    })
    try {
      renderCard()
      await user.click(await screen.findByRole("switch", { name: "Bu cihazda bildirim al" }))
      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith(
          expect.stringContaining("Bu tarayıcı site verisi saklamıyor")
        )
      })
    } finally {
      setItem.mockRestore()
    }
    expect(fetchMock).toHaveBeenCalledWith(BASE, expect.objectContaining({ method: "POST" }))
    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/spd_1`, { method: "DELETE" })
    expect(subscription.unsubscribe).toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("subscribes nothing when the permission is refused", async () => {
    const user = userEvent.setup()
    answer(server())
    const { pushManager } = stubBrowser({ asked: "denied" })
    renderCard()
    await user.click(await screen.findByRole("switch", { name: "Bu cihazda bildirim al" }))
    expect(await screen.findByText(/bildirim izni engellenmiş/)).toBeInTheDocument()
    expect(pushManager.subscribe).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalledWith(BASE, expect.objectContaining({ method: "POST" }))
  })

  it("shows this device on, its groups and a test push", async () => {
    const user = userEvent.setup()
    answer(server({ devices: [device(), device({ id: "spd_2", label: "Mac · Chrome" })] }))
    stubBrowser({ permission: "granted", subscribed: true })
    writeThisDevice({ user_id: "user_1", device_id: "spd_1", endpoint: ENDPOINT })
    renderCard()
    expect(await screen.findByRole("switch", { name: "Bu cihazda bildirim al" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Siparişler ve iadeler" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Ödemeler" })).not.toBeChecked()
    await user.click(screen.getByRole("checkbox", { name: "Ödemeler" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(`${BASE}/spd_1`, {
        method: "PATCH",
        body: { groups: ["orders", "stock", "payments"] },
      })
    })
    await user.click(screen.getByRole("button", { name: "Deneme bildirimi gönder" }))
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Deneme bildirimi gönderildi.")
    })
    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/spd_1/test`, { method: "POST", body: {} })
    expect(screen.getByText("Mac · Chrome")).toBeInTheDocument()
  })

  it("turns this device off: its record removed and the subscription dropped", async () => {
    const user = userEvent.setup()
    answer(server({ devices: [device()] }))
    const { subscription } = stubBrowser({ permission: "granted", subscribed: true })
    writeThisDevice({ user_id: "user_1", device_id: "spd_1", endpoint: ENDPOINT })
    renderCard()
    await user.click(await screen.findByRole("switch", { name: "Bu cihazda bildirim al" }))
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Bu cihazda bildirimler kapatıldı.")
    })
    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/spd_1`, { method: "DELETE" })
    expect(subscription.unsubscribe).toHaveBeenCalled()
    expect(readThisDevice()).toBeNull()
  })

  it("removes another of one's devices from the list", async () => {
    const user = userEvent.setup()
    answer(server({ devices: [device({ id: "spd_2", label: "Mac · Chrome" })] }))
    stubBrowser({})
    renderCard()
    await user.click(await screen.findByRole("button", { name: "Mac · Chrome cihazını kaldır" }))
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Cihaz kaldırıldı.")
    })
    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/spd_2`, { method: "DELETE" })
  })
})
