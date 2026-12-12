import { Link } from "@tanstack/react-router"
import { ChevronLeft, Ellipsis } from "lucide-react"
import { Children, Fragment, isValidElement, useState } from "react"
import type { ReactElement, ReactNode } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"
import { ADMIN_UI_NS } from "../i18n"
import { Button } from "../ui/button"
import { ActionSheet } from "./action-sheet"
import { HeaderSaveActions } from "./header-save-actions"
import { useMobileBar, useMobileBarPage } from "../hooks/use-mobile-bar"
import { setSelectMode, useSelectMode } from "../hooks/use-select-mode"
import { phoneLine } from "./page-header-line"
import { MetaLine } from "./page-header-parts"
import type { PageHeaderProps } from "./page-header-parts"

// In the bar beside the title: at most this many, the rest behind "…"
const TRAILING_MAX = 2

/** The header's actions one by one, fragments opened (a page passes several in one). */
function actionItems(action: ReactNode): ReactNode[] {
  return Children.toArray(action).flatMap((item) =>
    isValidElement(item) && item.type === Fragment
      ? actionItems((item as ReactElement<{ children?: ReactNode }>).props.children)
      : [item]
  )
}

/** The page's own save is no button in the bar: on a phone it is the action bar. */
const isSave = (item: ReactNode) => isValidElement(item) && item.type === HeaderSaveActions

/**
 * The actions in the bar: icons only (their names stay their accessible
 * names), at most two, the last ones (the primary is the last); the rest
 * behind "…" (an action sheet). A list's "Seç" goes there too, or stands
 * as a word before the icons when there is no "…" (no second menu beside
 * a page's own). While picking, "Bitti" alone.
 */
function BarActions({ action }: { action: ReactNode }) {
  const { t } = useTranslation(ADMIN_UI_NS)
  const [open, setOpen] = useState(false)
  const select = useSelectMode()
  if (select.active) {
    return (
      <Button
        type="button"
        variant="ghost"
        className="h-9 px-3 text-[17px] font-semibold"
        aria-pressed="true"
        onClick={() => {
          setSelectMode(false)
        }}
      >
        {t("list.pickDone")}
      </Button>
    )
  }
  const items = actionItems(action)
  if (items.length === 0 && !select.available) {
    return null
  }
  const saves = items.filter(isSave)
  const shown = items.filter((item) => !isSave(item))
  const inline = shown.length > TRAILING_MAX ? shown.slice(-TRAILING_MAX) : shown
  const rest = shown.length > TRAILING_MAX ? shown.slice(0, -TRAILING_MAX) : []
  const more = t("headerMenu.more")
  const pickInSheet = select.available && rest.length > 0
  const pick = (onDone?: () => void) => (
    <Button
      type="button"
      variant={onDone ? "outline" : "ghost"}
      data-bar-pick=""
      className={onDone ? undefined : "px-2.5 text-[17px] font-normal"}
      onClick={() => {
        onDone?.()
        setSelectMode(true)
      }}
    >
      {t("list.pick")}
    </Button>
  )
  return (
    <div
      data-slot="mobile-bar-actions"
      className="flex items-center gap-1 [&_[data-slot=button]]:h-9 [&_[data-slot=button]]:rounded-full [&_[data-slot=button]:has(svg)]:w-9 [&_[data-slot=button]:has(svg)]:gap-0 [&_[data-slot=button]:has(svg)]:px-0 [&_[data-slot=button]:has(svg)]:text-[0px] [&_[data-slot=button]_svg]:size-5"
    >
      {saves}
      {select.available && !pickInSheet ? pick() : null}
      {inline}
      {rest.length > 0 ? (
        <>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-bar-more=""
            aria-label={more}
            title={more}
            onClick={() => {
              setOpen(true)
            }}
          >
            <Ellipsis />
          </Button>
          <ActionSheet open={open} onOpenChange={setOpen} title={more}>
            {rest}
            {pickInSheet
              ? pick(() => {
                  setOpen(false)
                })
              : null}
          </ActionSheet>
        </>
      ) : null}
    </div>
  )
}

/** Back to where the page belongs: a chevron, its name for screen readers. */
function BackLink({ back }: { back: NonNullable<PageHeaderProps["back"]> }) {
  return (
    <Link
      to={back.to}
      search={back.search ?? {}}
      aria-label={back.label}
      title={back.label}
      className="flex size-11 items-center justify-center text-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring"
    >
      <ChevronLeft className="size-7 shrink-0" strokeWidth={2} aria-hidden="true" />
    </Link>
  )
}

/**
 * `PageHeader` on a phone with the app shell's bar (spec §4): every
 * screen's title (its h1) is in the bar beside the shop's mark, a pushed
 * screen's back chevron before them, the actions at the bar's end. Under
 * the bar only the page's badge and live line (a record's short
 * description); prose describing the screen is left out on a phone.
 */
export function MobilePageHeader({
  title,
  description,
  meta,
  action,
  badge,
  back,
  record = false,
}: Pick<PageHeaderProps, "title" | "description" | "meta" | "action" | "badge" | "back"> & {
  /** A record's own page (it names its back): a short description is its live line. */
  record?: boolean
}) {
  const bar = useMobileBar()
  const pushed = back !== undefined
  useMobileBarPage(pushed, true)
  const line = record ? phoneLine(meta, description) : meta
  return (
    <>
      {pushed && bar.leading ? createPortal(<BackLink back={back} />, bar.leading) : null}
      {bar.title ? createPortal(<h1 className="min-w-0 truncate">{title}</h1>, bar.title) : null}
      {bar.trailing ? createPortal(<BarActions action={action} />, bar.trailing) : null}
      {badge || line ? (
        <header data-slot="page-header" className="flex flex-col items-start gap-1.5">
          {badge ? <div className="flex flex-wrap items-center gap-2">{badge}</div> : null}
          <MetaLine meta={line} />
        </header>
      ) : (
        // Nothing to show, but the page still has its header: the page-fill rules key on
        // it (theme/page-fill.css), without it a KPI row was shrunk and cut (2026-12-12)
        <span data-slot="page-header" hidden />
      )}
    </>
  )
}
