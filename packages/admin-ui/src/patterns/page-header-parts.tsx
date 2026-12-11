import { Fragment } from "react"
import type { ReactNode } from "react"

export interface PageHeaderProps {
  title: string
  /** One sentence; none when the title says it all. */
  description?: string | undefined
  /**
   * A short line of live data under the title instead of an explanation
   * ("128 sipariş · 3'ü kargo bekliyor"): muted, one line, tabular figures.
   * Several parts are joined with a middle dot.
   */
  meta?: ReactNode | ReactNode[]
  /** The page's one primary action; secondary ones belong in a menu. */
  action?: ReactNode
  /** Next to the title: a status badge. */
  badge?: ReactNode
  /**
   * The list this page belongs to, in the view it came from (`search`).
   * `inline`: a small arrow button before the title instead of a line of
   * its own over it (a long editor, where that line is a row lost); its
   * `label` is then the button's accessible name ("Ürünlere dön").
   */
  back?:
    { to: string; search?: Record<string, string>; label: string; inline?: boolean } | undefined
  /**
   * Held under the top bar while the page scrolls (a long editor whose
   * save sits in the header, WordPress's): the title keeps one line, the
   * back link scrolls away. Its height is the page's `--page-header-height`,
   * so what sticks under it (a section bar, a side column) stands below.
   * The header must sit straight in the page's column (`flex-col` with
   * `--grid-gap`): it sticks within that.
   */
  sticky?: boolean
}

/** The header's live-data line: its parts in one muted line, a middle dot between them. */
export function MetaLine({ meta }: { meta: PageHeaderProps["meta"] }) {
  const parts = (Array.isArray(meta) ? meta : [meta]).filter(
    (part) => part !== null && part !== undefined && part !== false && part !== ""
  )
  if (parts.length === 0) {
    return null
  }
  return (
    <p
      data-slot="page-header-meta"
      className="tabular flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground"
    >
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? <span aria-hidden="true">·</span> : null}
          <span className="min-w-0">{part}</span>
        </Fragment>
      ))}
    </p>
  )
}
