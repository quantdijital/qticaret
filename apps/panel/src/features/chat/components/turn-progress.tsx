import { Check } from "lucide-react"
import { useTranslation } from "react-i18next"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import type { ChatStep } from "../api/types"
import { finishedSteps } from "../steps"

/**
 * A turn on its way: the steps done, small and muted, then the one going
 * on with a turning mark ("Satış raporu okunuyor…"). Before any step:
 * "Düşünüyor…". The words are the server's, never the model's.
 */
export function TurnProgress({ steps }: { steps: readonly ChatStep[] }) {
  const { t } = useTranslation()
  const done = finishedSteps(steps)
  const current = steps[steps.length - 1]?.label ?? t("ai.chat.thinking")
  return (
    <div className="flex flex-col gap-1.5 text-sm text-muted-foreground">
      {done.length > 0 ? (
        <ul aria-label={t("ai.chat.stepsDone")} className="flex flex-col gap-1 text-xs">
          {done.map((label) => (
            <li key={label} className="flex items-center gap-1.5">
              <Check aria-hidden="true" className="size-3.5 shrink-0 text-success" />
              {label}
            </li>
          ))}
        </ul>
      ) : null}
      {/* The AI mark breathing and a light passing over the words (docs/18 §4.6) */}
      <p role="status" className="flex items-center gap-2">
        <AiSparkle twinkle className="size-[18px]" />
        {/* A new step's words blur in over the last one's */}
        <span key={current} className="ai-reveal-seg">
          <span className="ai-shimmer-text">{current}</span>
        </span>
      </p>
    </div>
  )
}
