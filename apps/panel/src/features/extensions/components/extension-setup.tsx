import { Check } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { ExtensionView } from "../state"

const P = "extensions.page.steps"
const STEPS = ["enter", "test", "done"] as const

/** Where the connection stands: nothing stored, stored but not confirmed, working. */
const stepOf = (view: ExtensionView): number =>
  view.status === "on" ? 2 : view.status === "attention" ? 1 : 0

/**
 * The three steps of connecting a service (bilgileri gir, test et,
 * bağlandı) over its own form, whose own buttons save, check and test.
 */
function ConnectSteps({ view }: { view: ExtensionView }) {
  const { t } = useTranslation()
  const step = stepOf(view)
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <ol className="flex flex-wrap items-center gap-x-5 gap-y-2" aria-label={t(`${P}.label`)}>
        {STEPS.map((key, index) => {
          const done = index < step || (index === 2 && step === 2)
          const current = index === step && !done
          return (
            <li
              key={key}
              aria-current={current ? "step" : undefined}
              className={cn(
                "flex items-center gap-2 text-sm",
                done || current ? "text-foreground" : "text-muted-foreground"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums",
                  done
                    ? "bg-success text-success-foreground"
                    : current
                      ? "bg-foreground text-background"
                      : "bg-muted text-muted-foreground"
                )}
              >
                {done ? <Check className="size-3" strokeWidth={3} /> : index + 1}
              </span>
              <span className={current ? "font-medium" : undefined}>{t(`${P}.${key}`)}</span>
              {done ? <span className="sr-only">{t(`${P}.doneLabel`)}</span> : null}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** Kurulum: the steps for a service to connect, then its own form. */
export function ExtensionSetup({ view, form }: { view: ExtensionView; form: ReactNode }) {
  return (
    <>
      {view.entry.kind === "connect" ? <ConnectSteps view={view} /> : null}
      {form}
    </>
  )
}
