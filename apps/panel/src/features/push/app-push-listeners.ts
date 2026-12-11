import type {
  FirebaseMessagingPlugin,
  NotificationActionPerformedEvent,
  TokenReceivedEvent,
} from "@capacitor-firebase/messaging"
import type { PluginListenerHandle } from "@capacitor/core"
import { panelPathOf } from "./panel-path"

/**
 * The store app's listeners on its notifications (adr/0094 §9). Each
 * returns its own stop, safe to call before the plugin has loaded (a
 * screen left at once, React's strict double start). The plugin keeps an
 * event until someone listens, so a tap that opened the app is heard once
 * the panel's shell is up.
 */

type Attach = (plugin: FirebaseMessagingPlugin) => Promise<PluginListenerHandle>[]

function listen(attach: Attach): () => void {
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
    const { FirebaseMessaging } = await import("@capacitor-firebase/messaging")
    if (isStopped()) {
      return
    }
    handles = await Promise.all(attach(FirebaseMessaging))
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

export interface AppPushHandlers {
  /** A push came (the app open, or one tapped): the bell reads again. */
  onAlert: () => void
  /** A notification tapped: the panel page it opens, its own path or the home. */
  onOpen: (path: string) => void
}

/**
 * A push arriving while the app is open refreshes the bell; a tapped one
 * opens its page in the panel (`data.url`, a panel path only; anything
 * else opens the home). Nothing from a notification leaves the app.
 */
export function listenAppPush({ onAlert, onOpen }: AppPushHandlers): () => void {
  return listen((plugin) => [
    plugin.addListener("notificationReceived", () => {
      onAlert()
    }),
    plugin.addListener(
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
}

/** FCM handed this phone a new token. */
export function listenAppToken(onToken: (token: string) => void): () => void {
  return listen((plugin) => [
    plugin.addListener("tokenReceived", ({ token }: TokenReceivedEvent) => {
      onToken(token)
    }),
  ])
}
