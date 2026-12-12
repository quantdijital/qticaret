import { ChevronRight } from "lucide-react"
import { useId } from "react"
import type { ComponentProps, ReactNode } from "react"
import { cn } from "../lib/utils"

/**
 * The phone's grouped sections (spec §7, iOS Settings): a small grey
 * header over white rows on the grey ground, hairlines inset to the text,
 * no card title or border of its own. `action` sits at the header's end
 * ("Tümü"). Phones only by use: a wide screen keeps its cards.
 */
export function InsetSection({
  title,
  action,
  className,
  children,
  ...props
}: Omit<ComponentProps<"section">, "title"> & {
  title?: ReactNode
  action?: ReactNode
}) {
  // A titled section is a region named by its header, for a screen reader's landmarks
  const id = useId()
  return (
    <section
      data-slot="inset-section"
      aria-labelledby={title ? id : undefined}
      className={cn("flex min-w-0 flex-col gap-1.5", className)}
      {...props}
    >
      {title || action ? (
        <div className="flex min-h-6 items-end justify-between gap-3 px-4">
          {title ? (
            <h2 id={id} className="text-[13px] leading-[18px] font-medium text-muted-foreground">
              {title}
            </h2>
          ) : null}
          {action ? <div className="text-[15px] leading-5">{action}</div> : null}
        </div>
      ) : null}
      {/* Each row but the last draws the hairline under its text, whatever wraps the row */}
      <div
        data-slot="inset-group"
        className="flex flex-col overflow-hidden rounded-xl bg-card [&>*:not(:last-child)_[data-slot=inset-row-text]]:border-b"
      >
        {children}
      </div>
    </section>
  )
}

/**
 * What a row that opens something is wrapped in (a Link, a button): the
 * press shows, the keyboard's outline sits inside the group.
 */
export const INSET_PRESS_CLASS =
  "block w-full text-left outline-none active:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"

/**
 * One row of an inset group: what leads it (a picture, an avatar), its
 * title and a muted line under it, what ends it (a value, a verb), a
 * chevron when it opens something (`chevron`; the caller wraps the row in
 * its Link or button with `INSET_PRESS_CLASS`). Free content goes in
 * `children`, between the text and the end.
 */
export function InsetRow({
  leading,
  title,
  subtitle,
  end,
  chevron = false,
  strong = false,
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "title"> & {
  leading?: ReactNode
  title?: ReactNode
  subtitle?: ReactNode
  end?: ReactNode
  chevron?: boolean
  strong?: boolean
}) {
  return (
    <div
      data-slot="inset-row"
      className={cn("flex min-h-12 items-center gap-3 pl-4", className)}
      {...props}
    >
      {leading}
      <span
        data-slot="inset-row-text"
        className="flex min-h-12 min-w-0 flex-1 items-center gap-3 self-stretch py-2.5 pr-4"
      >
        {title !== undefined || subtitle !== undefined ? (
          <span className="flex min-w-0 flex-1 flex-col">
            {title !== undefined ? (
              <span
                className={cn(
                  "min-w-0 truncate text-base leading-[22px]",
                  strong ? "font-semibold" : "font-medium"
                )}
              >
                {title}
              </span>
            ) : null}
            {subtitle ? (
              <span className="min-w-0 truncate text-sm leading-5 text-muted-foreground">
                {subtitle}
              </span>
            ) : null}
          </span>
        ) : null}
        {children}
        {end !== undefined ? (
          <span
            className={cn(
              "flex shrink-0 flex-col items-end gap-1 text-right text-base leading-[22px] tabular-nums",
              strong ? "font-semibold" : "font-medium"
            )}
          >
            {end}
          </span>
        ) : null}
        {chevron ? (
          <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
        ) : null}
      </span>
    </div>
  )
}

/** A label on the left, its value on the right (Ödeme's rows). */
export function InsetValueRow({
  label,
  value,
  strong = false,
  muted = false,
}: {
  label: ReactNode
  value: ReactNode
  strong?: boolean
  /** The value said in words ("Ücretsiz"), not a sum. */
  muted?: boolean
}) {
  return (
    <InsetRow
      strong={strong}
      end={<span className={cn(muted && "font-normal text-muted-foreground")}>{value}</span>}
    >
      <span className={cn("min-w-0 flex-1 text-base", strong && "font-semibold")}>{label}</span>
    </InsetRow>
  )
}

export type StepState = "done" | "current" | "todo"

/**
 * How far a record has come (spec §7): a strip of steps, done and current
 * ones in ink (the current one's name set heavier), the rest faint, each
 * named under its bar. No brand here: it stays for the screen's tiny accents.
 * The steps are the caller's, from the record's real state.
 */
export function StepStrip({
  steps,
  label,
}: {
  steps: { key: string; label: string; state: StepState }[]
  label: string
}) {
  return (
    <ol aria-label={label} className="grid auto-cols-fr grid-flow-col gap-2">
      {steps.map((step) => (
        <li
          key={step.key}
          aria-current={step.state === "current" ? "step" : undefined}
          className="flex min-w-0 flex-col gap-1.5"
        >
          <span
            aria-hidden="true"
            className={cn(
              "h-1 rounded-full",
              step.state === "todo" ? "bg-border" : "bg-foreground"
            )}
          />
          <span
            className={cn(
              "truncate text-[13px] leading-[18px]",
              step.state === "todo" && "text-muted-foreground",
              step.state === "done" && "text-foreground",
              step.state === "current" && "font-semibold text-foreground"
            )}
          >
            {step.label}
          </span>
        </li>
      ))}
    </ol>
  )
}

/**
 * A record's head on a phone (spec §7): its state and time on one line,
 * the big value, one muted line of who · how · how many, and its steps.
 */
export function MobileSummary({
  status,
  time,
  value,
  line,
  children,
}: {
  status: ReactNode
  time?: ReactNode
  value: ReactNode
  line?: ReactNode
  children?: ReactNode
}) {
  return (
    <section data-slot="mobile-summary" className="flex min-w-0 flex-col gap-3 px-1">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">{status}</div>
        {time ? (
          <span className="shrink-0 text-[15px] text-muted-foreground tabular-nums">{time}</span>
        ) : null}
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-[32px] leading-[38px] font-[650] tracking-[-0.03em] tabular-nums">
          {value}
        </span>
        {line ? <span className="truncate text-base text-muted-foreground">{line}</span> : null}
      </div>
      {children}
    </section>
  )
}
