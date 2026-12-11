/**
 * Where the app keeps its tokens (adr/0094 Ek 2026-12-11 §6): the iOS
 * Keychain or the Android Keystore, through `capacitor-secure-storage-plugin`.
 * Never `localStorage` (docs/04): the plugin's own web stand-in writes
 * there, so in a browser (the app target run with `vite`) the tokens are
 * kept in memory only and a reload signs out.
 */

export interface SecretStore {
  get: (key: string) => Promise<string | null>
  set: (key: string, value: string) => Promise<void>
  remove: (key: string) => Promise<void>
}

/** The plugin's methods the store uses (its `SecureStoragePlugin` object). */
export interface SecureStoragePluginLike {
  get: (options: { key: string }) => Promise<{ value: string }>
  set: (options: { key: string; value: string }) => Promise<{ value: boolean }>
  remove: (options: { key: string }) => Promise<{ value: boolean }>
}

// The plugin rejects a read of a key it does not hold with this sentence
const MISSING = /does not exist/i

export function memorySecretStore(): SecretStore {
  const values = new Map<string, string>()
  return {
    get: (key) => Promise.resolve(values.get(key) ?? null),
    set: (key, value) => {
      values.set(key, value)
      return Promise.resolve()
    },
    remove: (key) => {
      values.delete(key)
      return Promise.resolve()
    },
  }
}

/**
 * The store over the plugin. A missing key reads as null; any other
 * keychain failure (the phone not yet unlocked after a restart) is thrown,
 * so a session is not taken for gone when it only cannot be read now.
 */
export function pluginSecretStore(plugin: SecureStoragePluginLike): SecretStore {
  return {
    get: async (key) => {
      try {
        return (await plugin.get({ key })).value
      } catch (error) {
        if (MISSING.test(error instanceof Error ? error.message : String(error))) {
          return null
        }
        throw error
      }
    },
    set: async (key, value) => {
      await plugin.set({ key, value })
    },
    remove: async (key) => {
      try {
        await plugin.remove({ key })
      } catch {
        // Nothing there to remove is what was wanted
      }
    },
  }
}

/**
 * The device's store, loaded on first use: the plugin only in the native
 * app, memory in a browser.
 */
export function deviceSecretStore(): SecretStore {
  let ready: Promise<SecretStore> | null = null
  const store = (): Promise<SecretStore> => {
    ready ??= (async () => {
      const { Capacitor } = await import("@capacitor/core")
      if (!Capacitor.isNativePlatform()) {
        return memorySecretStore()
      }
      const { SecureStoragePlugin } = await import("capacitor-secure-storage-plugin")
      return pluginSecretStore(SecureStoragePlugin)
    })()
    return ready
  }
  return {
    get: async (key) => (await store()).get(key),
    set: async (key, value) => {
      await (await store()).set(key, value)
    },
    remove: async (key) => {
      await (await store()).remove(key)
    },
  }
}
