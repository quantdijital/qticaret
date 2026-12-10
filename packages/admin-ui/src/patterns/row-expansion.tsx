import { ChevronDown } from "lucide-react"
import type { KeyboardEvent, ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { ADMIN_UI_NS } from "../i18n"
import { Button } from "../ui/button"
import { cn } from "../lib/utils"

/**
 * A list whose rows open in place (docs/18 §7 "Yerinde açılan satır"):
 * one open at a time, its key in the address (`useOpenRow`), the record's
 * facts and actions drawn under its row instead of in a dialog.
 */
export interface RowExpansion<T> {
  /** The open row's key, or none. */
  open: string | null
  onOpenChange: (key: string | null) => void
  /** What the open row shows under it. */
  render: (row: T) => ReactNode
  /** The record's name, for its open/close button. */
  rowLabel: (row: T) => string
  /** A row that has nothing more to show stays shut. */
  canOpen?: (row: T) => boolean
}

export const detailId = (scope: string, key: string) => `${scope}-row-${key}`

/** The row's own toggle: it names the record and says whether it is open. */
export function RowToggle({
  open,
  controls,
  label,
  onToggle,
}: {
  open: boolean
  controls: string
  label: string
  onToggle: () => void
}) {
  const { t } = useTranslation(ADMIN_UI_NS)
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-8 text-muted-foreground"
      data-row-toggle=""
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      aria-label={t(open ? "rows.close" : "rows.open", { name: label })}
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
    >
      <ChevronDown
        aria-hidden="true"
        className={cn("transition-transform", open && "rotate-180")}
      />
    </Button>
  )
}

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

/**
 * `j` and `k` open the next and the previous row (and move the focus onto
 * its toggle), as in a mail list; never while a field is being typed in or
 * with a modifier held.
 */
export function rowKeys<T>(
  event: KeyboardEvent<HTMLElement>,
  rows: readonly T[],
  rowKey: (row: T) => string,
  expansion: RowExpansion<T>
): void {
  if (
    (event.key !== "j" && event.key !== "k") ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    typing(event.target)
  ) {
    return
  }
  const keys = rows.filter((row) => expansion.canOpen?.(row) ?? true).map(rowKey)
  if (keys.length === 0) {
    return
  }
  event.preventDefault()
  const at = expansion.open === null ? -1 : keys.indexOf(expansion.open)
  const next =
    event.key === "j" ? keys[Math.min(at + 1, keys.length - 1)] : keys[at <= 0 ? 0 : at - 1]
  if (next === undefined || next === expansion.open) {
    return
  }
  expansion.onOpenChange(next)
  const table = event.currentTarget
  // Once drawn, the toggle of the row just opened takes the focus
  requestAnimationFrame(() => {
    table
      .querySelector<HTMLElement>(`[data-row-key="${CSS.escape(next)}"] [data-row-toggle]`)
      ?.focus()
  })
}
