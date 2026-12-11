import type { ReactNode } from "react"
import { CollapsibleSection } from "./collapsible-section"
import type { CollapseOptions } from "./collapsible-section"
import { cn } from "../lib/utils"
import { useFieldHintStyle } from "../hooks/use-field-hints"
import { TitleTip } from "./info-tip"

interface SectionCardProps {
  title: string
  /** One sentence under the title; none when the title says it all. */
  description?: string
  /** Right of the title: a link, a toggle. */
  action?: ReactNode
  /** Body without padding, for tables and lists that run edge to edge. */
  flush?: boolean
  className?: string | undefined
  /** Folds to its title and a one-line summary (a page's secondary parts, docs/18 §7). */
  collapse?: CollapseOptions | undefined
  children: ReactNode
}

/** A titled surface on a page (docs/18 §7): the panel's main building block. */
export function SectionCard({
  title,
  description,
  action,
  flush = false,
  className,
  collapse,
  children,
}: SectionCardProps) {
  // Under `FieldHints style="tip"` the sentence folds into an (i) beside the title
  const tip = useFieldHintStyle() === "tip" && Boolean(description)
  if (collapse) {
    return (
      <CollapsibleSection
        {...collapse}
        title={title}
        description={description}
        action={action}
        className={className}
      >
        {children}
      </CollapsibleSection>
    )
  }
  return (
    <section
      data-slot="section-card"
      className={cn(
        "flex min-w-0 flex-col rounded-xl border bg-card text-card-foreground shadow-card",
        className
      )}
    >
      {/* The action goes under the title when the two do not fit side by side (a phone) */}
      <header className="flex min-h-14 flex-wrap items-start justify-between gap-x-4 gap-y-3 px-5 pt-4 pb-3">
        <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-0.5">
          {tip ? (
            <div className="flex min-w-0 items-start gap-1.5">
              <h2 className="text-[15px] leading-6 font-semibold">{title}</h2>
              <TitleTip title={title} hint={description} />
            </div>
          ) : (
            <h2 className="text-[15px] leading-6 font-semibold">{title}</h2>
          )}
          {description && !tip ? (
            <p className="text-[13px] leading-5 text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {/* Never wider than the card: on a phone its buttons wrap instead of running out */}
        {action ? (
          <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{action}</div>
        ) : null}
      </header>
      <div className={cn("flex min-w-0 flex-1 flex-col", flush ? "" : "px-5 pb-5")}>{children}</div>
    </section>
  )
}
