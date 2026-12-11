import type {
  NotificationActionPerformedEvent,
  NotificationReceivedEvent,
  TokenReceivedEvent,
} from "@capacitor-firebase/messaging"
import type { ActionPerformed } from "@capacitor/local-notifications"
import type { PluginListenerHandle } from "@capacitor/core"
import { nativePlatform } from "@/features/native/platform"
import { showOpenAppPush } from "./app-push-display"
import { panelPathOf } from "./panel-path"

/**
 * The store app's listeners on its notifications (adr/0094 §9). Each
 * returns its own stop, safe to call before the plugin has loaded (a
 * screen left at once, React's strict double start). The plugin keeps an
 * event until someone listens, so a tap that opened the app is heard once
 * the panel's shell is up.
 */

/**
 * Listens through a plugin's module. The module is a promise's value, never
 * the plugin: Capacitor's plugin object answers every name, `then` too, so
 * a promise resolved with it never settles (app-push.ts).
 */
function listen<M>(
  load: () => Promise<M>,
  attach: (module: M) => Promise<PluginListenerHandle>[]
): () => void {
  let stopped = false
  let handles: PluginListenerHandle[] = []
  // Read through a call: the stop below changes it while the loading awaits
  const isStopped = () => stopped
  const removeAll = () => {
    for (const handle of handles) {
      void handle.remove()
    }
  }
  void (async () => {
    const module = await load()
    if (isStopped()) {
      return
    }
    handles = await Promise.all(attach(module))
    if (isStopped()) {
      removeAll()
    }
  })().catch(() => {
    // No plugin here: no notifications to hear
  })
  return () => {
    stopped = true
    removeAll()
  }
}

const messaging = () => import("@capacitor-firebase/messaging")
const local = () => import("@capacitor/local-notifications")

export interface AppPushHandlers {
  /** A push came (the app open, or one tapped): the bell reads again. */
  onAlert: () => void
  /** A notification tapped: the panel page it opens, its own path or the home. */
  onOpen: (path: string) => void
}

/**
 * A push arriving while the app is open refreshes the bell and shows (on
 * Android, as a local notification: app-push-display.ts); a tapped one
 * opens its page in the panel (`data.url`, a panel path only; anything
 * else opens the home). Nothing from a notification leaves the app.
 */
export function listenAppPush({ onAlert, onOpen }: AppPushHandlers): () => void {
  const stopPush = listen(messaging, ({ FirebaseMessaging }) => [
    FirebaseMessaging.addListener(
      "notificationReceived",
      ({ notification }: NotificationReceivedEvent) => {
        onAlert()
        void showOpenAppPush(notification)
      }
    ),
    FirebaseMessaging.addListener(
      "notificationActionPerformed",
      ({ actionId, notification }: NotificationActionPerformedEvent) => {
        onAlert()
        // A dismissed notification opens nothing
        if (actionId !== "dismiss") {
          onOpen(panelPathOf(notification.data))
        }
      }
    ),
  ])
  if (nativePlatform() !== "android") {
    return stopPush
  }
  // The open app's own notifications (Android): their page kept in `extra`
  const stopLocal = listen(local, ({ LocalNotifications }) => [
    LocalNotifications.addListener(
      "localNotificationActionPerformed",
      ({ actionId, notification }: ActionPerformed) => {
        onAlert()
        if (actionId !== "dismiss") {
          onOpen(panelPathOf(notification.extra))
        }
      }
    ),
  ])
  return () => {
    stopPush()
    stopLocal()
  }
}

/** FCM handed this phone a new token. */
export function listenAppToken(onToken: (token: string) => void): () => void {
  return listen(messaging, ({ FirebaseMessaging }) => [
    FirebaseMessaging.addListener("tokenReceived", ({ token }: TokenReceivedEvent) => {
      onToken(token)
    }),
  ])
}
