import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "@tanstack/react-router"
import { useEffect } from "react"
import { isNativeApp } from "@/features/native/platform"
import { ALERTS_KEY } from "@/features/notifications/api"
import { listenAppPush } from "./app-push-listeners"
import { normalPanelPath } from "./panel-path"

/** What the panel's service worker tells an open panel (public/sw.js). */
export const PUSH_ALERT = "qt-push:alert"
export const PUSH_OPEN = "qt-push:open"

/**
 * The open panel hears its service worker (adr/0094 §2): a push came, so
 * the bell reads again now rather than at its next minute; a tapped
 * notification moves the panel to its page without a reload. In the store
 * app the same, from its FCM plugin (adr/0094 §9; app-push-listeners.ts).
 */
export function usePushMessages() {
  const client = useQueryClient()
  const router = useRouter()
  useEffect(() => {
    if (!isNativeApp()) {
      return
    }
    return listenAppPush({
      onAlert: () => {
        void client.invalidateQueries({ queryKey: ALERTS_KEY })
      },
      onOpen: (path) => {
        void router.navigate({ href: path })
      },
    })
  }, [client, router])
  useEffect(() => {
    if (!("serviceWorker" in navigator)) {
      return
    }
    const worker = navigator.serviceWorker
    const onMessage = (event: MessageEvent) => {
      if (event.origin && event.origin !== window.location.origin) {
        return
      }
      const data = event.data as { type?: unknown; url?: unknown } | null
      if (data?.type !== PUSH_ALERT && data?.type !== PUSH_OPEN) {
        return
      }
      void client.invalidateQueries({ queryKey: ALERTS_KEY })
      // A page of this panel only, as the app's taps (panel-path.ts)
      const path = data.type === PUSH_OPEN ? normalPanelPath(data.url) : null
      if (path) {
        void router.navigate({ href: path })
      }
    }
    worker.addEventListener("message", onMessage)
    // Messages wait until the page says it listens
    worker.startMessages()
    return () => {
      worker.removeEventListener("message", onMessage)
    }
  }, [client, router])
}
