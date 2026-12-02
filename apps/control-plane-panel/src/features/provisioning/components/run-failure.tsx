import { useTranslation } from "react-i18next"
import type { Run, RunStep } from "@/features/provisioning/api"
import { nextKey, shopStateKey } from "@/features/provisioning/run-rules"
import { codeText } from "@/features/provisioning/words"

/**
 * A failed step opened (RunTimeline): what happened, what state the shop
 * is in, what to do next, and the control plane's code on a detail line
 * for whoever looks into it (an engineer, a support request).
 */
export function RunFailure({ run, step }: { run: Run; step: RunStep }) {
  const { t } = useTranslation()
  const code = step.error_code ?? run.error_code
  return (
    <div className="mt-1.5 flex flex-col gap-2 rounded-md border border-destructive/30 bg-destructive-soft/60 px-3 py-2.5 text-[13px] leading-5">
      <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
        <dt className="font-medium text-destructive-text">{t("run.failure.what")}</dt>
        <dd>{codeText(t, code) ?? t("setup.unknownCode")}</dd>
        <dt className="font-medium text-destructive-text">{t("run.failure.state")}</dt>
        <dd>{t(shopStateKey(run, step))}</dd>
        <dt className="font-medium text-destructive-text">{t("run.failure.next")}</dt>
        <dd>{t(nextKey(run.kind))}</dd>
      </dl>
      {code ? (
        <p className="text-xs text-muted-foreground">
          {t("run.failure.code")}{" "}
          <code className="font-mono break-all text-foreground/80">{code}</code>
        </p>
      ) : null}
    </div>
  )
}
