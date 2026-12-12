import { useCallback, useEffect, useState } from "react"
import type { ReactNode } from "react"
import { cn } from "../lib/utils"
import { setMobileBar, useMobileBar } from "../hooks/use-mobile-bar"

/** Whether the page has scrolled at all: the bar's hairline shows then. */
function useScrolled(): boolean {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const read = () => {
      setScrolled(window.scrollY > 0)
    }
    read()
    window.addEventListener("scroll", read, { passive: true })
    return () => {
      window.removeEventListener("scroll", read)
    }
  }, [])
  return scrolled
}

/**
 * The phone's top app bar (spec §4), under 768 px only: one 52 px row
 * under the status bar, the same on every screen (the owner, 2026-12-12:
 * the shop's logo always in view, no large title that folds away). From
 * the start: a pushed screen's back chevron, the shop's mark (`brand`),
 * the page's title, its actions at the end (`PageHeader` draws them in).
 * Solid; a hairline under it once the page scrolls. It holds no app data:
 * the panel mounts it in its shell with the shop's mark.
 */
export function MobileTopBar({ brand, className }: { brand?: ReactNode; className?: string }) {
  const { pushed } = useMobileBar()
  const scrolled = useScrolled()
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
  return (
    <div
      data-slot="mobile-top-bar"
      data-pushed={pushed ? "true" : undefined}
      data-scrolled={scrolled ? "true" : undefined}
      className={cn(
        "group/bar sticky top-0 z-(--z-chrome) border-b border-transparent bg-background pt-[var(--sat,0px)] transition-[border-color] duration-150 ease-out data-[scrolled=true]:border-border md:hidden",
        className
      )}
    >
      <div
        data-slot="mobile-top-bar-row"
        className="flex h-(--mobile-bar-height) items-center gap-2.5 pr-[max(0.75rem,var(--sar,0px))] pl-[max(1rem,var(--sal,0px))] group-data-[pushed=true]/bar:pl-[max(0.25rem,var(--sal,0px))]"
      >
        <div ref={leading} className="-mr-1.5 flex shrink-0 items-center empty:hidden" />
        {brand ? (
          // The shop's mark at one size on every screen: 28 px tall, its width as drawn
          <div
            data-slot="mobile-top-bar-brand"
            className="flex h-7 max-w-24 shrink-0 items-center group-data-[pushed=true]/bar:max-w-16"
          >
            {brand}
          </div>
        ) : null}
        <div
          ref={title}
          className="flex min-w-0 flex-1 items-center text-[17px] leading-[22px] font-semibold tracking-[-0.01em] [&>*]:truncate"
        />
        <div ref={trailing} className="flex shrink-0 items-center gap-1 empty:hidden" />
      </div>
    </div>
  )
}
