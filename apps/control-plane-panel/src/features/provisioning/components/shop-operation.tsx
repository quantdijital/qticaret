import { CircleCheck, CircleX, X } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { formatRelative } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { useMe } from "@/features/auth/api"
import { useShopRuns } from "@/features/provisioning/api"
import type { Run } from "@/features/provisioning/api"
import { codeText, kindName } from "@/features/provisioning/words"
import { canManageShops } from "@/features/tenants/permissions"
import { OperationStrip } from "./operation-strip"
import { RunBody } from "./run-card"

/** A run that ended while the page was open: its result in one line, until put away. */
function EndedStrip({ run, onClose }: { run: Run; onClose: () => void }) {
  const { t } = useTranslation()
  const failed = run.status === "failed"
  const reason = failed
    ? (codeText(t, (run.steps ?? []).find((step) => step.status === "failed")?.error_code) ??
      codeText(t, run.error_code))
    : null
  const Icon = failed ? CircleX : CircleCheck
  return (
    <div
      role="status"
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-[13px] leading-5",
        failed
          ? "border-destructive/30 bg-destructive-soft/60"
          : "border-success/30 bg-success-soft/60"
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn("size-4 shrink-0", failed ? "text-destructive" : "text-success")}
      />
      <span className="flex min-w-0 flex-[1_1_14rem] flex-wrap items-baseline gap-x-2">
        <span className={cn("font-medium", failed ? "text-destructive" : "text-success-text")}>
          {t(failed ? "ops.endedFailed" : "ops.endedDone", { kind: kindName(t, run.kind) })}
        </span>
        {reason ? <span className="text-muted-foreground">{reason}</span> : null}
      </span>
      <span className="shrink-0 text-muted-foreground">
        {formatRelative(run.finished_at ?? run.started_at)}
      </span>
      <button
        type="button"
        onClick={onClose}
        aria-label={t("ops.dismiss")}
        title={t("ops.dismiss")}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  )
}

/**
 * The shop page's operation strip (stage two: in its header, over every
 * tab): while the shop's latest run goes, what runs, the step, how far,
 * the time, and its steps opened under it in place (no other tab). A run
 * that ends while the page is open leaves its result in one line (done or
 * failed, and why) until put away. Only to who reads runs; read with the
 * runs' own query, so it polls while the run goes and stops after.
 */
export function ShopOperation({ tenantId }: { tenantId: string }) {
  const { t } = useTranslation()
  const me = useMe()
  const allowed = canManageShops(me?.role)
  const runs = useShopRuns(tenantId, allowed)
  const run = runs.data?.latest ?? null
  const [open, setOpen] = useState(false)
  const [ended, setEnded] = useState<string | null>(null)
  const watched = useRef<string | null>(null)
  const panel = useId()
  useEffect(() => {
    if (run?.status === "running") {
      watched.current = run.id
    } else if (run !== null && watched.current === run.id) {
      // Seen running here and now over: its result stays in sight
      setEnded(run.id)
      watched.current = null
    }
  }, [run])
  if (!allowed || !run) {
    return null
  }
  if (run.status !== "running") {
    return ended === run.id ? (
      <EndedStrip
        run={run}
        onClose={() => {
          setEnded(null)
        }}
      />
    ) : null
  }
  const steps = run.steps ?? []
  const current = steps.find((step) => step.status === "running") ?? null
  return (
    <div className="flex flex-col gap-2">
      <OperationStrip
        tenantId={tenantId}
        operation={{
          kind: run.kind,
          step: current?.name ?? null,
          started_at: run.started_at,
          steps: {
            done: steps.filter((step) => step.status === "succeeded" || step.status === "skipped")
              .length,
            total: steps.length,
          },
        }}
        steps={{
          open,
          controls: panel,
          onToggle: () => {
            setOpen((was) => !was)
          },
        }}
      />
      {open ? (
        <div
          id={panel}
          role="region"
          aria-label={t("run.label", { kind: kindName(t, run.kind) })}
          className="rounded-md border bg-card px-4 py-3"
        >
          <RunBody run={run} />
        </div>
      ) : null}
    </div>
  )
}
