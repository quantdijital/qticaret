import { describe, expect, it, vi } from "vitest"
import { deviceSecretStore, pluginSecretStore } from "./secure-storage"

vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }))
const plugin = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(() => Promise.resolve({ value: true })),
  remove: vi.fn(() => Promise.resolve({ value: true })),
}))
vi.mock("capacitor-secure-storage-plugin", () => ({ SecureStoragePlugin: plugin }))

describe("pluginSecretStore", () => {
  it("reads, writes and removes through the plugin", async () => {
    plugin.get.mockResolvedValueOnce({ value: "secret" })
    const store = pluginSecretStore(plugin)
    await expect(store.get("k")).resolves.toBe("secret")
    await store.set("k", "v")
    await store.remove("k")
    expect(plugin.set).toHaveBeenCalledWith({ key: "k", value: "v" })
    expect(plugin.remove).toHaveBeenCalledWith({ key: "k" })
  })

  it("reads a key it does not hold as null", async () => {
    plugin.get.mockRejectedValueOnce(new Error("Item with given key does not exist"))
    await expect(pluginSecretStore(plugin).get("k")).resolves.toBeNull()
  })

  it("throws any other keychain failure, so a session is not taken for gone", async () => {
    plugin.get.mockRejectedValueOnce(new Error("Keychain error -25308: interaction not allowed"))
    await expect(pluginSecretStore(plugin).get("k")).rejects.toThrow(/Keychain/)
  })

  it("treats removing a missing key as done", async () => {
    plugin.remove.mockRejectedValueOnce(new Error("Item with given key does not exist"))
    await expect(pluginSecretStore(plugin).remove("k")).resolves.toBeUndefined()
  })
})

describe("deviceSecretStore", () => {
  it("keeps tokens in memory outside the native app, never in localStorage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem")
    const store = deviceSecretStore()
    await store.set("qticaret.app.session.demo", "tokens")
    await expect(store.get("qticaret.app.session.demo")).resolves.toBe("tokens")
    expect(setItem).not.toHaveBeenCalled()
    expect(plugin.set).not.toHaveBeenCalled()
    setItem.mockRestore()
  })
})
