import { useCallback, useEffect } from "react"
import { useTranslation } from "react-i18next"
import { ADMIN_UI_NS } from "../i18n"
import { cn } from "../lib/utils"
import { setMobileBar, useMobileBar } from "../hooks/use-mobile-bar"
import { setSelectMode, useSelectMode } from "../hooks/use-select-mode"
import { Button } from "../ui/button"

/**
 * The phone's top app bar (spec §4), under 768 px only: a 44 px row under
 * the status bar holding what the page in view puts in it (`PageHeader`
 * draws into it on a phone). A root screen's large title lies in the page
 * under it; once that has scrolled under the bar, the bar shows the title
 * small, centred, and its hairline fades in (150 ms). A pushed screen has
 * its back link and title in the bar from the start. Solid, no blur.
 * A root list that can pick several has "Seç" at its start ("Bitti" while
 * picking, spec §5). It holds no app data: the panel mounts it in its shell.
 */
export function MobileTopBar({ className }: { className?: string }) {
  const { t } = useTranslation(ADMIN_UI_NS)
  const { collapsed, pushed } = useMobileBar()
  const select = useSelectMode()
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
        "sticky top-0 z-(--z-chrome) border-b border-transparent bg-background pt-[var(--sat,0px)] transition-colors duration-150 ease-out data-[collapsed=true]:border-border md:hidden",
        className
      )}
    >
      {/* Three columns: the sides as wide as what they hold, the title the room between them.
          Centred on the screen while the sides match; never under a button when they do not
          (a list's three actions, a pushed screen's back link): it truncates instead */}
      <div
        data-slot="mobile-top-bar-row"
        className="grid h-(--mobile-bar-height) grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-1 pr-[max(0.5rem,var(--sar,0px))] pl-[max(0.5rem,var(--sal,0px))]"
      >
        <div className="flex min-w-0 items-center">
          <div ref={leading} className="flex min-w-0 shrink-0 items-center empty:hidden" />
          {select.available && !pushed ? (
            <Button
              variant="ghost"
              size="sm"
              className={cn("h-11 px-2 text-[17px]", select.active && "font-semibold")}
              aria-pressed={select.active}
              onClick={() => {
                setSelectMode(!select.active)
              }}
            >
              {select.active ? t("list.pickDone") : t("list.pick")}
            </Button>
          ) : null}
        </div>
        <div
          ref={title}
          className={cn(
            "pointer-events-none flex h-full min-w-0 items-center justify-center overflow-hidden px-1 text-center text-[17px] leading-[22px] font-semibold transition-opacity duration-150 ease-out motion-reduce:transition-none",
            "[&>*]:truncate",
            shown ? "opacity-100" : "opacity-0"
          )}
        />
        <div ref={trailing} className="flex items-center justify-end gap-1" />
      </div>
    </div>
  )
}
