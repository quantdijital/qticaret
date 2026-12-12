import { useEffect } from "react"
import type { ComponentProps } from "react"
import { createPortal } from "react-dom"
import { countActionBar } from "../hooks/use-action-bar"
import { cn } from "../lib/utils"

/**
 * The phone's sticky bottom bar for a screen's next step (spec §7; the
 * order page's bar #732, generalised): held over the home indicator and
 * on the keyboard while it is up, in place of the tab bar. Its buttons are
 * 50 px tall: the primary fills the width (`className="flex-1"` on it), at
 * most one secondary beside it as a square, the rest behind "…". Phones
 * only (under 768 px); it draws nothing wider. While it stands, the root
 * carries `data-action-bar`, so the page's foot leaves its room
 * (`--bottom-chrome`, theme/mobile.css).
 */
export function ActionBar({ className, children, ...props }: ComponentProps<"div">) {
  useEffect(() => {
    countActionBar(1)
    return () => {
      countActionBar(-1)
    }
  }, [])
  if (typeof document === "undefined") {
    return null
  }
  return createPortal(
    <div
      data-slot="action-bar"
      {...props}
      className={cn(
        "fixed inset-x-0 bottom-(--kb) z-(--z-chrome) flex items-center gap-2 border-t bg-card pt-2.5 pr-[max(1rem,var(--sar,0px))] pb-[max(0.625rem,var(--sab,0px))] pl-[max(1rem,var(--sal,0px))] md:hidden",
        "[&_[data-slot=button]]:h-12.5 [&_[data-slot=button]]:rounded-xl [&_[data-slot=button]]:text-base",
        "[&_[data-slot=button][data-size^=icon]]:w-12.5",
        className
      )}
    >
      {children}
    </div>,
    document.body
  )
}
