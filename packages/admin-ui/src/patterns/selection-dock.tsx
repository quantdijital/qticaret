import { useEffect, useRef } from "react"
import type { ReactNode } from "react"
import { createPortal } from "react-dom"
import { countActionBar } from "../hooks/use-action-bar"
import { useIsMobile } from "../hooks/use-mobile"

/**
 * Where a list's bulk actions stand (spec §5): in place wider than a
 * phone; on a phone, at the screen's foot instead of the tab bar while
 * rows are picked, the count first as the bar's title. The page's foot
 * leaves the bar's measured room (`--actionbar-height`, theme/mobile.css).
 */
export function SelectionDock({ children }: { children: ReactNode }) {
  const phone = useIsMobile()
  if (!phone) {
    return <>{children}</>
  }
  return <Dock>{children}</Dock>
}

function Dock({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    countActionBar(1)
    const root = document.documentElement
    const node = box.current
    const observer =
      node && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            root.style.setProperty("--actionbar-height", `${String(node.offsetHeight)}px`)
          })
        : null
    if (node) {
      observer?.observe(node)
    }
    return () => {
      observer?.disconnect()
      root.style.removeProperty("--actionbar-height")
      countActionBar(-1)
    }
  }, [])
  return createPortal(
    <div
      ref={box}
      data-slot="selection-dock"
      className="fixed inset-x-0 bottom-(--kb) z-(--z-chrome) border-t bg-card pr-[var(--sar,0px)] pb-[var(--sab,0px)] pl-[var(--sal,0px)] md:hidden [&>[role=region]]:border-t-0 [&>[role=region]]:bg-transparent [&>[role=region]]:px-4 [&>[role=region]]:py-3 [&>[role=region]>[aria-live]]:w-full [&>[role=region]>[aria-live]]:text-base"
    >
      {children}
    </div>,
    document.body
  )
}
