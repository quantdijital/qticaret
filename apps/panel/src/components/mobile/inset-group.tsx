import { ChevronRight } from "lucide-react"
import { useId } from "react"
import type { ComponentProps, ReactNode } from "react"
import { cn } from "@qticaret/admin-ui/lib/utils"

/**
 * The phone's inset grouped list (spec §6–§8, as iOS Settings): white
 * rows on the grey ground in a 12 px rounded group, hairlines inset to
 * the text, a small grey header above. Phones only: a screen draws these
 * under 768 px in place of its cards.
 */
export function InsetGroup({
  title,
  end,
  className,
  children,
  ...props
}: Omit<ComponentProps<"section">, "title"> & {
  /** The group's small header ("İletişim", "Siparişler"). */
  title?: ReactNode
  /** Right of the header: a count or one text action. */
  end?: ReactNode
}) {
  const id = useId()
  return (
    <section
      aria-labelledby={title ? id : undefined}
      className={cn("flex min-w-0 flex-col gap-1.5", className)}
      {...props}
    >
      {title || end ? (
        <div className="flex items-baseline justify-between gap-3 px-4">
          {title ? (
            <h2 id={id} className="text-[13px] font-medium text-muted-foreground">
              {title}
            </h2>
          ) : null}
          {end ? <span className="text-[13px] text-muted-foreground">{end}</span> : null}
        </div>
      ) : null}
      <ul className="overflow-hidden rounded-xl bg-card">{children}</ul>
    </section>
  )
}

// A row holding a field or a switch: 52 px at least, the keyboard's outline only
export const INSET_ROW =
  "group/row flex min-h-13 w-full items-center gap-3.5 pl-4 text-left text-base outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"

// A row that goes somewhere (a link, a button): the same, pressed quietly under the finger
export const INSET_LINK = `${INSET_ROW} active:bg-muted`

// The text part, which carries the hairline so it starts where the text does
const INSET_TEXT =
  "flex min-h-13 min-w-0 flex-1 items-center gap-3 border-b py-3 pr-4 group-last/item:border-b-0"

/**
 * One row: an optional leading (thumbnail, icon), its label with an
 * optional line under it, then its value on the right and, for a row that
 * goes somewhere, a chevron. `as` the element given (a link, a button);
 * a plain row draws in a `div`.
 */
export function InsetRow({
  leading,
  label,
  sub,
  value,
  chevron = false,
  children,
}: {
  leading?: ReactNode
  label?: ReactNode
  sub?: ReactNode
  value?: ReactNode
  chevron?: boolean
  /** The row's own control (a switch, a stepper) instead of a value. */
  children?: ReactNode
}) {
  return (
    <>
      {leading}
      <span className={INSET_TEXT}>
        {label || sub ? (
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            {label ? <span className="truncate">{label}</span> : null}
            {sub ? <span className="truncate text-sm text-muted-foreground">{sub}</span> : null}
          </span>
        ) : null}
        {value !== undefined && value !== null ? (
          <span className="shrink-0 text-right tabular-nums">{value}</span>
        ) : null}
        {children}
        {chevron ? (
          <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
        ) : null}
      </span>
    </>
  )
}

/** A list item of a group; rows read their last one by it (no hairline under it). */
export function InsetItem({ className, ...props }: ComponentProps<"li">) {
  return <li className={cn("group/item", className)} {...props} />
}
