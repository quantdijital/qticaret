import { ChevronRight, Info } from "lucide-react"
import { useTranslation } from "react-i18next"

const POINTS = ["what", "who", "tell"] as const

/**
 * Restore said in the panel (stage two; owner default 2026-12-02): what
 * a restore does, that an engineer does it on the server, and what to
 * tell them. No link out and no button: restoring stays an engineer's
 * job. Folded by default under one line; opened, three short points.
 */
export function RestoreGuide() {
  const { t } = useTranslation()
  return (
    <details className="group text-[13px] leading-5 text-muted-foreground">
      <summary className="flex cursor-pointer list-none items-start gap-2 rounded-sm outline-none select-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <Info className="h-lh w-4 shrink-0" aria-hidden="true" />
        <span className="flex-1">{t("restore.summary")}</span>
        <ChevronRight
          aria-hidden="true"
          className="h-lh w-4 shrink-0 transition-transform group-open:rotate-90"
        />
      </summary>
      <dl className="mt-2 flex flex-col gap-2 pl-6">
        {POINTS.map((point) => (
          <div key={point}>
            <dt className="font-medium text-foreground">{t(`restore.${point}.title`)}</dt>
            <dd>{t(`restore.${point}.text`)}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}
