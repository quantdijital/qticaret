import { CircleX } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useNow } from "@qticaret/admin-ui/hooks/use-now"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import { Alert, AlertDescription, AlertTitle } from "@qticaret/admin-ui/ui/alert"
import type { Run, RunStatus } from "@/features/provisioning/api"
import { codeText, durationText, kindName, stepName } from "@/features/provisioning/words"
import { RunTimeline } from "./run-timeline"

const TONES: Record<RunStatus, StatusTone> = {
  running: "info",
  succeeded: "success",
  failed: "danger",
}

export function RunStatusBadge({ status }: { status: RunStatus }) {
  const { t } = useTranslation()
  return <StatusBadge tone={TONES[status]}>{t(`setup.runStatus.${status}`)}</StatusBadge>
}

/** The run's facts in one line: who started it, when, how long it took (ticking while it runs), how far. */
export function RunFacts({ run }: { run: Run }) {
  const { t } = useTranslation()
  const now = useNow(run.status === "running")
  const steps = run.steps ?? []
  const done = steps.filter((step) => step.status === "succeeded" || step.status === "skipped")
  const total = durationText(
    t,
    run.started_at,
    run.status === "running" ? now.toISOString() : run.finished_at
  )
  const facts = [
    t("run.by", { name: run.requested_by_name ?? t("run.system") }),
    t("run.startedAt", { at: formatDateTime(run.started_at) }),
    total ? t(run.status === "running" ? "run.elapsed" : "run.took", { time: total }) : null,
    steps.length > 0 ? t("run.progress", { done: done.length, total: steps.length }) : null,
  ].filter(Boolean)
  return <span className="tabular">{facts.join(" · ")}</span>
}

/** A failed run whose failure no step carries (a run stopped by a restart): said above the line. */
function RunWideFailure({ run }: { run: Run }) {
  const { t } = useTranslation()
  if (run.status !== "failed" || (run.steps ?? []).some((step) => step.status === "failed")) {
    return null
  }
  return (
    <Alert variant="destructive">
      <CircleX aria-hidden="true" />
      <AlertTitle>{t("run.failedTitle", { kind: kindName(t, run.kind) })}</AlertTitle>
      <AlertDescription>
        {codeText(t, run.error_code) ?? t("setup.unknownCode")}{" "}
        <code className="font-mono text-xs text-muted-foreground">{run.error_code}</code>
      </AlertDescription>
    </Alert>
  )
}

/** One run's body: a failure no step carries, then the timeline (the latest run's card and a run's dialog). */
export function RunBody({ run }: { run: Run }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-4">
      <RunWideFailure run={run} />
      <RunTimeline run={run} label={t("setup.stepsLabel")} />
    </div>
  )
}

/**
 * The shop's latest run (Ek C10) as a run view: its kind as the title,
 * who started it, when and for how long (ticking while it goes) under it,
 * its state on the right, then its steps on a timeline, read every two
 * seconds while it runs. Before any run, what "Kur" will do.
 */
export function LatestRunCard({ run }: { run: Run | null }) {
  const { t } = useTranslation()
  if (!run) {
    return (
      <SectionCard title={t("setup.latestTitle")} description={t("setup.noneText")}>
        <ol className="flex list-decimal flex-col gap-1 pl-5 text-[13px] leading-5 text-muted-foreground">
          {(["allocate", "database", "migrate", "start", "owner_invite", "activate"] as const).map(
            (step) => (
              <li key={step}>{stepName(t, step)}</li>
            )
          )}
        </ol>
      </SectionCard>
    )
  }
  return (
    <section
      aria-label={t("run.label", { kind: kindName(t, run.kind) })}
      className="flex min-w-0 flex-col rounded-lg border bg-card text-card-foreground shadow-card"
    >
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b px-5 pt-4 pb-3.5">
        <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-0.5">
          <span className="text-xs font-medium text-muted-foreground">
            {t("setup.latestTitle")}
          </span>
          <h2 className="text-[15px] leading-6 font-semibold">{kindName(t, run.kind)}</h2>
          <p className="text-[13px] leading-5 text-muted-foreground">
            <RunFacts run={run} />
          </p>
        </div>
        <RunStatusBadge status={run.status} />
      </header>
      <div className="flex flex-1 flex-col px-5 pt-4 pb-5">
        <RunBody run={run} />
      </div>
    </section>
  )
}
