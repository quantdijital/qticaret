import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { MyPushDevices, PushDevice } from "@/features/push/api"
import { writeAppDevice } from "@/features/push/app-device"
import { MyPushCard } from "./my-push-card"

const fetchMock = vi.hoisted(() => vi.fn())
const store = vi.hoisted(() => new Map<string, string>())
const openSettings = vi.hoisted(() => vi.fn(() => Promise.resolve()))
const plugin = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  getToken: vi.fn(),
  deleteToken: vi.fn(),
}))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/features/auth/api/me", () => ({ useCurrentUser: () => ({ id: "user_1" }) }))
vi.mock("@/features/native/platform", () => ({
  isNativeApp: () => true,
  nativePlatform: () => "android",
}))
vi.mock("@/features/native/barcode", () => ({ openAppSettings: openSettings }))
vi.mock("@capacitor-firebase/messaging", () => ({ FirebaseMessaging: plugin }))
vi.mock("@capacitor/preferences", () => ({
  Preferences: {
    get: ({ key }: { key: string }) => Promise.resolve({ value: store.get(key) ?? null }),
    set: ({ key, value }: { key: string; value: string }) => {
      store.set(key, value)
      return Promise.resolve()
    },
    remove: ({ key }: { key: string }) => {
      store.delete(key)
      return Promise.resolve()
    },
  },
}))

const BASE = "/admin/staff/me/push-devices"
const TOKEN = `${"a".repeat(40)}:APA91b${"B".repeat(100)}`

const device = (over: Partial<PushDevice> = {}): PushDevice => ({
  id: "spd_1",
  kind: "fcm",
  label: "Android · Uygulama",
  groups: ["orders"],
  last_seen_at: "2026-12-10T09:00:00.000Z",
  created_at: null,
  ...over,
})

const server = (over: Partial<MyPushDevices> = {}): MyPushDevices => ({
  enabled: false,
  public_key: null,
  fcm_enabled: true,
  groups: ["orders", "stock"],
  devices: [],
  ...over,
})

function answer(stored: MyPushDevices) {
  fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
    if (url === BASE && !init?.method) {
      return Promise.resolve(stored)
    }
    if (url === BASE && init?.method === "POST") {
      return Promise.resolve({ device: device() })
    }
    return Promise.resolve({ id: "spd_1", deleted: true })
  })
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

const SWITCH = { name: "Bu telefonda bildirim al" }

describe("MyPushCard in the store app (adr/0094 §9)", () => {
  beforeEach(() => {
    store.clear()
    fetchMock.mockReset()
    openSettings.mockClear()
    vi.mocked(toast.success).mockReset()
    vi.mocked(toast.error).mockReset()
    for (const mock of Object.values(plugin)) {
      mock.mockReset()
    }
    plugin.checkPermissions.mockResolvedValue({ receive: "prompt" })
    plugin.requestPermissions.mockResolvedValue({ receive: "granted" })
    plugin.getToken.mockResolvedValue({ token: TOKEN })
    plugin.deleteToken.mockResolvedValue(undefined)
  })

  it("says app push is off on this server", async () => {
    answer(server({ fcm_enabled: false }))
    renderCard()
    expect(await screen.findByText("Bu sunucuda anlık bildirim kapalı.")).toBeInTheDocument()
    expect(screen.queryByRole("switch")).not.toBeInTheDocument()
  })

  it("asks the permission on the tap, then registers this phone's token", async () => {
    const user = userEvent.setup()
    answer(server())
    renderCard()
    const toggle = await screen.findByRole("switch", SWITCH)
    expect(plugin.requestPermissions).not.toHaveBeenCalled()
    await user.click(toggle)
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Bu cihazda bildirimler açıldı.")
    })
    expect(plugin.requestPermissions).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(BASE, {
      method: "POST",
      body: { kind: "fcm", token: TOKEN, platform: "android", label: "Android · Uygulama" },
    })
  })

  it("points to the phone's Settings after a refused permission", async () => {
    const user = userEvent.setup()
    answer(server())
    plugin.checkPermissions.mockResolvedValue({ receive: "denied" })
    renderCard()
    expect(await screen.findByText(/bildirim izni kapalı/)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Telefon ayarlarını aç" }))
    expect(openSettings).toHaveBeenCalled()
    expect(screen.queryByRole("switch")).not.toBeInTheDocument()
  })

  it("shows this phone on with its groups and test button; turning off drops its token", async () => {
    const user = userEvent.setup()
    answer(server({ devices: [device()] }))
    plugin.checkPermissions.mockResolvedValue({ receive: "granted" })
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN })
    renderCard()
    const toggle = await screen.findByRole("switch", SWITCH)
    expect(toggle).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Siparişler ve iadeler" })).toBeChecked()
    expect(screen.getByRole("button", { name: "Deneme bildirimi gönder" })).toBeInTheDocument()
    await user.click(toggle)
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Bu cihazda bildirimler kapatıldı.")
    })
    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/spd_1`, { method: "DELETE" })
    expect(plugin.deleteToken).toHaveBeenCalled()
    expect(store.size).toBe(0)
  })

  // Last: a build found without Firebase stays so for the app's life (module state)
  it("says the build has no Firebase set up instead of failing", async () => {
    const user = userEvent.setup()
    answer(server())
    plugin.getToken.mockRejectedValue(
      new Error("Default FirebaseApp is not initialized in this process")
    )
    renderCard()
    await user.click(await screen.findByRole("switch", SWITCH))
    expect(await screen.findByText(/bildirim henüz ayarlanmamış/)).toBeInTheDocument()
    expect(toast.error).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalledWith(BASE, expect.objectContaining({ method: "POST" }))
  })
})
