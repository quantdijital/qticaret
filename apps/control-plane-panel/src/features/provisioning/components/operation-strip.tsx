import { Link } from "@tanstack/react-router"
import { ChevronRight } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useNow } from "@qticaret/admin-ui/hooks/use-now"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { durationText, kindName, stepName } from "@/features/provisioning/words"

export interface StripOperation {
  kind: string
  /** The step it is on; null between two steps. */
  step: string | null
  started_at: string
  /** Steps done and in all; absent when not known (a list row). */
  steps?: { done: number; total: number } | undefined
  /** Silent past the control plane's limit: its process may have stopped. */
  silent?: boolean | undefined
}

/**
 * An operation in progress in one line (docs/18 "Üst panel: yönetim
 * merkezi dili", OperationStrip): what runs, the step it is on, how far,
 * the elapsed time ticking, and a link to the run on the shop's
 * "Altyapı" tab. `shop` names the shop where the strip stands outside its
 * page (the overview, the top bar's list). No animation: the clock is
 * the sign of life.
 */
export function OperationStrip({
  operation,
  tenantId,
  shop,
  className,
  steps,
}: {
  operation: StripOperation
  tenantId: string
  shop?: string | null | undefined
  className?: string
  /** On the shop's own page: the steps open under the strip instead of a link away (stage two). */
  steps?: { open: boolean; onToggle: () => void; controls: string } | undefined
}) {
  const { t } = useTranslation()
  const now = useNow(true)
  const elapsed = durationText(t, operation.started_at, now.toISOString())
  const tone = operation.silent ? "warning" : "info"
  return (
    <div
      role="status"
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-[13px] leading-5",
        tone === "info" ? "border-info/30 bg-info-soft/60" : "border-warning/40 bg-warning-soft/60",
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn("size-2 shrink-0 rounded-full", tone === "info" ? "bg-info" : "bg-warning")}
      />
      <span className="flex min-w-0 flex-[1_1_14rem] flex-wrap items-baseline gap-x-2">
        {shop ? <span className="truncate font-semibold">{shop}</span> : null}
        <span
          className={cn("font-medium", tone === "info" ? "text-info-text" : "text-warning-text")}
        >
          {t(operation.silent ? "ops.silentKind" : "ops.runningKind", {
            kind: kindName(t, operation.kind),
          })}
        </span>
        {operation.step && stepName(t, operation.step) !== kindName(t, operation.kind) ? (
          <span className="truncate text-muted-foreground">{stepName(t, operation.step)}</span>
        ) : null}
      </span>
      <span className="tabular shrink-0 text-muted-foreground">
        {[
          operation.steps
            ? t("run.progress", { done: operation.steps.done, total: operation.steps.total })
            : null,
          elapsed,
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
      {steps ? (
        <button
          type="button"
          aria-expanded={steps.open}
          aria-controls={steps.controls}
          onClick={steps.onToggle}
          className="inline-flex shrink-0 items-center gap-0.5 rounded-sm font-medium outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {t(steps.open ? "ops.hideSteps" : "ops.showSteps")}
          <ChevronRight
            aria-hidden="true"
            className={cn("size-3.5 transition-transform", steps.open && "rotate-90")}
          />
        </button>
      ) : (
        <Link
          to="/tenants/$id"
          params={{ id: tenantId }}
          search={{ part: "setup" }}
          className="inline-flex shrink-0 items-center gap-0.5 font-medium hover:underline"
        >
          {t("ops.details")}
          <ChevronRight aria-hidden="true" className="size-3.5" />
        </Link>
      )}
    </div>
  )
}
