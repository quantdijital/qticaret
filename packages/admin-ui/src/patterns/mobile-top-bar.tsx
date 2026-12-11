import { useCallback, useEffect } from "react"
import { cn } from "../lib/utils"
import { setMobileBar, useMobileBar } from "../hooks/use-mobile-bar"

/**
 * The phone's top app bar (spec §4), under 768 px only: a 44 px row under
 * the status bar holding what the page in view puts in it (`PageHeader`
 * draws into it on a phone). A root screen's large title lies in the page
 * under it; once that has scrolled under the bar, the bar shows the title
 * small, centred, and its hairline fades in (150 ms). A pushed screen has
 * its back link and title in the bar from the start. Solid, no blur.
 * It holds no app data: the panel mounts it in its shell.
 */
export function MobileTopBar({ className }: { className?: string }) {
  const { collapsed, pushed } = useMobileBar()
  const leading = useCallback((el: HTMLDivElement | null) => {
    setMobileBar({ leading: el })
  }, [])
  const title = useCallback((el: HTMLDivElement | null) => {
    setMobileBar({ title: el })
  }, [])
  const trailing = useCallback((el: HTMLDivElement | null) => {
    setMobileBar({ trailing: el })
  }, [])
  // Pages draw themselves into the bar only while it is there
  useEffect(() => {
    setMobileBar({ host: true })
    return () => {
      setMobileBar({ host: false })
    }
  }, [])
  const shown = collapsed || pushed
  return (
    <div
      data-slot="mobile-top-bar"
      data-collapsed={shown ? "true" : undefined}
      className={cn(
        "sticky top-0 z-30 border-b border-transparent bg-background pt-[var(--sat,0px)] transition-colors duration-150 ease-out data-[collapsed=true]:border-border md:hidden",
        className
      )}
    >
      <div className="relative flex h-(--mobile-bar-height) items-center gap-1 pr-[max(0.5rem,var(--sar,0px))] pl-[max(0.5rem,var(--sal,0px))]">
        <div ref={leading} className="flex min-w-0 shrink-0 items-center empty:hidden" />
        {/* A root's: centred over the whole row, clear of the buttons on both sides. A pushed
            screen's: between its back link and its actions, so a long name never runs under
            the back link's words; it truncates instead */}
        <div
          ref={title}
          className={cn(
            "pointer-events-none flex items-center justify-center text-center text-[17px] leading-[22px] font-semibold transition-opacity duration-150 ease-out motion-reduce:transition-none",
            pushed
              ? "h-full min-w-0 flex-1 px-1"
              : "absolute inset-y-0 left-1/2 w-[calc(100%-11rem)] -translate-x-1/2",
            "[&>*]:truncate",
            shown ? "opacity-100" : "opacity-0"
          )}
        />
        <div ref={trailing} className="ml-auto flex shrink-0 items-center gap-1" />
      </div>
    </div>
  )
}
