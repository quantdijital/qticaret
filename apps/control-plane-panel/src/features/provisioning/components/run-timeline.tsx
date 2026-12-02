import {
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleX,
  Clock,
  TriangleAlert,
  Undo2,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useNow } from "@qticaret/admin-ui/hooks/use-now"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { Run, RunStep, StepStatus } from "@/features/provisioning/api"
import {
  clockText,
  codeText,
  durationText,
  isWarning,
  outputText,
  stepName,
} from "@/features/provisioning/words"
import { RunFailure } from "./run-failure"

const MARKS: Record<StepStatus, { icon: LucideIcon; tone: string }> = {
  pending: { icon: CircleDashed, tone: "text-muted-foreground/70" },
  running: { icon: Clock, tone: "text-info" },
  succeeded: { icon: CircleCheck, tone: "text-success" },
  skipped: { icon: CircleMinus, tone: "text-muted-foreground" },
  failed: { icon: CircleX, tone: "text-destructive" },
  compensated: { icon: Undo2, tone: "text-warning" },
}

/** One step on the line: its mark, name, state in words, start and duration (live while it runs). */
function StepRow({ step, run, now }: { step: RunStep; run: Run; now: Date }) {
  const { t } = useTranslation()
  const warning = isWarning(step)
  const { icon: Icon, tone } = warning
    ? { icon: TriangleAlert, tone: "text-warning" }
    : MARKS[step.status]
  const running = step.status === "running"
  const took = durationText(t, step.started_at, running ? now.toISOString() : step.finished_at)
  const outputs = outputText(t, step)
  const failed = step.status === "failed"
  return (
    <li
      className="relative grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 pb-3 last:pb-0"
      aria-current={running ? "step" : undefined}
    >
      {/* The line between marks: drawn under each but the last */}
      <span
        aria-hidden="true"
        className="absolute top-6 bottom-0 left-[0.5625rem] w-px bg-muted-foreground/30 [li:last-child>&]:hidden"
      />
      <span className="relative flex h-6 items-center justify-center bg-card">
        <Icon aria-hidden="true" className={cn("size-4", tone)} />
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-h-6 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
          <span
            className={cn(
              "text-sm",
              step.status === "pending" ? "text-muted-foreground" : "font-medium",
              running && "text-info-text"
            )}
          >
            {stepName(t, step.name)}
          </span>
          <span className="tabular text-xs text-muted-foreground">
            {[
              t(`setup.stepStatus.${step.status}`),
              step.attempts > 1 ? t("setup.attempts", { count: step.attempts }) : null,
              step.started_at ? clockText(step.started_at) : null,
              took,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
        {outputs.length > 0 ? (
          <p className="text-[13px] leading-5 text-muted-foreground">{outputs.join(" · ")}</p>
        ) : null}
        {failed ? <RunFailure run={run} step={step} /> : null}
        {warning ? (
          <p className="text-[13px] leading-5 text-warning-text">
            {codeText(t, step.error_code)}
            {step.name === "owner_invite" || step.name === "resend_invite"
              ? ` ${t("setup.inviteHint")}`
              : ""}{" "}
            <code className="font-mono text-xs text-muted-foreground">{step.error_code}</code>
          </p>
        ) : null}
      </div>
    </li>
  )
}

/**
 * A run's steps as a vertical timeline (docs/18 "Üst panel: yönetim
 * merkezi dili", RunTimeline): each step's mark and state in words, when
 * it started and how long it took; the running step's time ticks; a failed
 * step opens to what happened, where the shop stands and what to do, its
 * code on a detail line; steps undone by the run's compensation say so.
 * One component for every kind of run (setup, upgrade, rollback, backup,
 * close).
 */
export function RunTimeline({ run, label }: { run: Run; label: string }) {
  const now = useNow(run.status === "running")
  const steps = run.steps ?? []
  return (
    <ol aria-label={label} className="flex flex-col">
      {steps.map((step) => (
        <StepRow key={step.name} step={step} run={run} now={now} />
      ))}
    </ol>
  )
}
