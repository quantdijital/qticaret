import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "@tanstack/react-router"
import { useEffect } from "react"

/** What the panel's service worker tells an open panel (public/sw.js). */
export const PUSH_ALERT = "qt-push:alert"
export const PUSH_OPEN = "qt-push:open"

/**
 * What a push may have changed (lib/cp-push/groups.ts): the overview and
 * the menu's shop count (health, operations), the payments (billing) and
 * the support desk (support).
 */
export const PUSHED_KEYS = [["dashboard"], ["fleet-overview"], ["billing"], ["support"]] as const

/** A path of this panel ("/tenants/…"), never another site's address ("//x", "https://…"). */
export const isPanelPath = (value: unknown): value is string =>
  typeof value === "string" && /^\/(?![/\\])/.test(value) && !value.includes("\\")

/**
 * The open panel hears its service worker (adr/0094 Ek 2026-12-11; the
 * shop panel's use-push-messages.ts): a push came, so what it is about
 * reads again now rather than at its next minute; a tapped notification
 * moves the panel to its page without a reload.
 */
export function usePushMessages() {
  const client = useQueryClient()
  const router = useRouter()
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
      for (const queryKey of PUSHED_KEYS) {
        void client.invalidateQueries({ queryKey })
      }
      if (data.type === PUSH_OPEN && isPanelPath(data.url)) {
        void router.navigate({ href: data.url })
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
