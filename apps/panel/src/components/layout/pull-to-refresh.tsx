import { useQueryClient } from "@tanstack/react-query"
import { useRouterState } from "@tanstack/react-router"
import { RefreshCw } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { useIsMobile } from "@qticaret/admin-ui/hooks/use-mobile"
import { hapticLight } from "@/lib/app/haptics"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { PULL_MAX, PULL_TRIGGER, depthOf, pullReach } from "./phone-gestures"

// The indicator stays this long at least, so a fast answer does not flicker
const MIN_SPIN_MS = 450

/**
 * Pull to refresh on a tab's own screen on a phone (spec §6): pulled down
 * at the page's top, one round indicator follows the finger, turning as it
 * comes; let go past the mark, the page's queries load again while it
 * turns, then it goes. The browser's own pull is off on phones
 * (`overscroll-behavior`, theme/mobile.css), so the shell never bounces.
 */
export function PullToRefresh() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const phone = useIsMobile()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const root = phone && depthOf(pathname) === 0
  const [reach, setReach] = useState(0)
  const [busy, setBusy] = useState(false)
  const start = useRef<number | null>(null)
  const reachRef = useRef(0)
  const spin = useRef<number | null>(null)
  // Leaving (another tab, a desktop width) drops the indicator's last wait
  useEffect(
    () => () => {
      if (spin.current !== null) {
        window.clearTimeout(spin.current)
      }
    },
    []
  )

  useEffect(() => {
    if (!root || busy) {
      return undefined
    }
    const onStart = (event: TouchEvent) => {
      // Only from the page's very top, and not inside a sheet or a list that scrolls itself
      const target = event.target as Element | null
      const inside = target?.closest("[role=dialog], [data-scroll-area]")
      start.current = window.scrollY <= 0 && !inside ? (event.touches[0]?.clientY ?? null) : null
    }
    const onMove = (event: TouchEvent) => {
      if (start.current === null) {
        return
      }
      const next = pullReach((event.touches[0]?.clientY ?? start.current) - start.current)
      // Felt once as the pull reaches its mark (spec §6)
      if (reachRef.current < PULL_TRIGGER && next >= PULL_TRIGGER) {
        hapticLight()
      }
      reachRef.current = next
      setReach(next)
    }
    const onEnd = () => {
      const pulled = reachRef.current
      start.current = null
      reachRef.current = 0
      setReach(0)
      if (pulled < PULL_TRIGGER) {
        return
      }
      setBusy(true)
      const began = performance.now()
      void queryClient
        .refetchQueries({ type: "active" })
        .catch(() => undefined)
        .finally(() => {
          const left = MIN_SPIN_MS - (performance.now() - began)
          spin.current = window.setTimeout(
            () => {
              spin.current = null
              setBusy(false)
            },
            Math.max(0, left)
          )
        })
    }
    window.addEventListener("touchstart", onStart, { passive: true })
    window.addEventListener("touchmove", onMove, { passive: true })
    window.addEventListener("touchend", onEnd)
    window.addEventListener("touchcancel", onEnd)
    return () => {
      window.removeEventListener("touchstart", onStart)
      window.removeEventListener("touchmove", onMove)
      window.removeEventListener("touchend", onEnd)
      window.removeEventListener("touchcancel", onEnd)
    }
  }, [root, busy, queryClient])

  if (!root || (reach === 0 && !busy)) {
    return null
  }
  const shown = busy ? PULL_TRIGGER : reach
  return (
    <div
      data-slot="pull-to-refresh"
      role={busy ? "status" : undefined}
      aria-label={busy ? t("mobile.refreshing") : undefined}
      className="pointer-events-none fixed inset-x-0 z-(--z-chrome) flex justify-center md:hidden"
      style={{
        top: "calc(var(--sat, 0px) + var(--mobile-bar-height))",
        transform: `translateY(${String(shown - 40)}px)`,
        opacity: Math.min(1, shown / PULL_TRIGGER),
      }}
    >
      <span className="grid size-9 place-items-center rounded-full border bg-card text-muted-foreground">
        <RefreshCw
          aria-hidden="true"
          className={cn("size-4", busy && "animate-spin motion-reduce:animate-none")}
          style={busy ? undefined : { transform: `rotate(${String((reach / PULL_MAX) * 300)}deg)` }}
        />
      </span>
    </div>
  )
}
