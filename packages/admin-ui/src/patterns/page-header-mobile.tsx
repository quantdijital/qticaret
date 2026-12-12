import { Link } from "@tanstack/react-router"
import { ChevronLeft, Ellipsis } from "lucide-react"
import { Children, Fragment, isValidElement, useRef, useState } from "react"
import type { ReactElement, ReactNode } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"
import { ADMIN_UI_NS } from "../i18n"
import { Button } from "../ui/button"
import { ActionSheet } from "./action-sheet"
import { HeaderSaveActions } from "./header-save-actions"
import { useMobileBar, useMobileBarPage } from "../hooks/use-mobile-bar"
import { MetaLine } from "./page-header-parts"
import type { PageHeaderProps } from "./page-header-parts"

// Longer than this, the back link says "Geri" (spec §4): the title needs the room
const BACK_LABEL_MAX = 12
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
 * The actions in the bar: up to two as they are (made compact), more and
 * the first stays while the rest go into "…" (an action sheet).
 */
function BarActions({ action }: { action: ReactNode }) {
  const { t } = useTranslation(ADMIN_UI_NS)
  const [open, setOpen] = useState(false)
  const items = actionItems(action)
  const saves = items.filter(isSave)
  const shown = items.filter((item) => !isSave(item))
  const inline = shown.length > TRAILING_MAX ? shown.slice(0, 1) : shown
  const rest = shown.length > TRAILING_MAX ? shown.slice(1) : []
  const more = t("headerMenu.more")
  return (
    // Before the primary (the last button but "…"), a labelled action shows its icon alone: its
    // name stays its accessible name; two labels left the title one letter (Medya, 2026-12-12)
    <div className="flex items-center gap-1 [&_[data-slot=button]]:h-9 [&_[data-slot=button]]:rounded-full [&_[data-slot=button][data-size^=icon]]:w-9 [&_[data-slot=button]:has(~[data-slot=button]:not([data-bar-more])):has(svg)]:w-9 [&_[data-slot=button]:has(~[data-slot=button]:not([data-bar-more])):has(svg)]:gap-0 [&_[data-slot=button]:has(~[data-slot=button]:not([data-bar-more])):has(svg)]:px-0 [&_[data-slot=button]:has(~[data-slot=button]:not([data-bar-more])):has(svg)]:text-[0px]">
      {saves}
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
            <Ellipsis className="size-[22px]" />
          </Button>
          <ActionSheet open={open} onOpenChange={setOpen} title={more}>
            {rest}
          </ActionSheet>
        </>
      ) : null}
    </div>
  )
}

/** Back to where the page belongs: a chevron and that screen's name, or "Geri" when long. */
function BackLink({ back }: { back: NonNullable<PageHeaderProps["back"]> }) {
  const { t } = useTranslation(ADMIN_UI_NS)
  const short = back.label.length <= BACK_LABEL_MAX
  return (
    <Link
      to={back.to}
      search={back.search ?? {}}
      aria-label={back.label}
      className="-ml-1 flex h-11 min-w-11 items-center gap-0.5 pr-2 text-[17px] leading-[22px] text-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring"
    >
      <ChevronLeft className="size-7 shrink-0" strokeWidth={2} aria-hidden="true" />
      <span className="max-w-[7.5rem] truncate">{short ? back.label : t("mobile.back")}</span>
    </Link>
  )
}

/**
 * `PageHeader` on a phone with the app shell's bar (spec §4). A root screen
 * shows a large title (32 px) and its live line in the page, the same
 * title small in the bar once it has scrolled under it (hidden from screen
 * readers: there is one h1). A pushed screen (`back`) has its back link
 * and its title (the h1) in the bar, and in the page only its badge and
 * live line (its description when it has none: a record's is its data). A
 * root's description, prose, is left out on a phone; the actions go to the
 * bar's end.
 */
export function MobilePageHeader({
  title,
  description,
  meta,
  action,
  badge,
  back,
}: Pick<PageHeaderProps, "title" | "description" | "meta" | "action" | "badge" | "back">) {
  const bar = useMobileBar()
  const heading = useRef<HTMLHeadingElement>(null)
  const pushed = back !== undefined
  useMobileBarPage(pushed, heading, true)
  const inBar = (
    <>
      {pushed && bar.leading ? createPortal(<BackLink back={back} />, bar.leading) : null}
      {bar.title
        ? createPortal(
            pushed ? (
              <h1 className="min-w-0 truncate">{title}</h1>
            ) : (
              <span aria-hidden="true">{title}</span>
            ),
            bar.title
          )
        : null}
      {action && bar.trailing ? createPortal(<BarActions action={action} />, bar.trailing) : null}
    </>
  )
  if (pushed) {
    // A record's description is its data (date · customer · total): kept as the live line
    const line = meta ?? description
    return (
      <>
        {inBar}
        {badge || line ? (
          <header data-slot="page-header" className="flex flex-col items-start gap-1.5">
            {badge ? <div className="flex flex-wrap items-center gap-2">{badge}</div> : null}
            <MetaLine meta={line} />
          </header>
        ) : null}
      </>
    )
  }
  return (
    <>
      {inBar}
      <header data-slot="page-header" className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1
            ref={heading}
            className="min-w-0 text-[32px] leading-[38px] font-[650] tracking-[-0.035em] wrap-anywhere"
          >
            {title}
          </h1>
          {badge}
        </div>
        <MetaLine meta={meta} />
      </header>
    </>
  )
}
