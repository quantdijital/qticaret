import { Check } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { StackedFormSections } from "@qticaret/admin-ui/patterns/form-section"
import type { ExtensionView } from "../state"
import { useLineText } from "../text"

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

/**
 * Once connected, one row instead of the steps: it works, and the
 * account's own facts (its number, the environment) in a compact list.
 */
function ConnectedRow({ view }: { view: ExtensionView }) {
  const { t } = useTranslation()
  const text = useLineText()
  const facts = (view.reading?.details ?? []).filter((fact) => fact.label !== "updated")
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border bg-card px-4 py-3 text-sm">
      <span className="flex items-center gap-2 font-medium">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
        {t(`${P}.done`)}
      </span>
      {facts.length > 0 ? (
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
          {facts.map((fact) => (
            <div key={fact.label} className="flex gap-1.5">
              <dt className="text-muted-foreground">{t(`extensions.facts.${fact.label}`)}</dt>
              <dd className="tabular-nums">{text(fact.value)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  )
}

/**
 * Kurulum or Ayarlar: a service to connect shows its steps until it
 * works, then one row; then its own form, each group's title over its
 * fields (the page is one column).
 */
export function ExtensionSetup({ view, form }: { view: ExtensionView; form: ReactNode }) {
  const connect = view.entry.kind === "connect"
  return (
    <>
      {connect ? (
        view.status === "on" ? (
          <ConnectedRow view={view} />
        ) : (
          <ConnectSteps view={view} />
        )
      ) : null}
      <StackedFormSections>{form}</StackedFormSections>
    </>
  )
}
