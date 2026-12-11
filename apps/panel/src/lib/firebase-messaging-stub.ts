/**
 * Stands in for Firebase's web SDK (`firebase/messaging`), which the panel
 * never installs (vite.config.ts aliases it here). `@capacitor-firebase/
 * messaging` imports it only in its web fallback, and the panel calls the
 * plugin in the store app alone, where the native side answers (adr/0094
 * §9; web push is the panel's own service worker). Should the fallback
 * ever run, it finds push unsupported.
 */

const unsupported = (): never => {
  throw new Error("firebase/messaging is not part of the panel")
}

export const isSupported = (): Promise<boolean> => Promise.resolve(false)
export const getMessaging = unsupported
export const getToken = unsupported
export const deleteToken = unsupported
export const onMessage = unsupported
