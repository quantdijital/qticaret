import { CircleAlert } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { AiCreditsExhausted } from "@/features/ai/components/ai-credits-exhausted"
import { AiCreditTopupDialog } from "@/features/settings/components/ai-credit-topup-dialog"

/** The backend's key for a turn refused because the platform credits ran out (adr/0085 §5). */
export const CREDITS_EXHAUSTED = "ai.credits_exhausted"

/**
 * A chat turn refused for want of credits (2026-12-03): the sentence, then
 * the owner's "Kredi yükle" opening the top-up request in place (or that
 * one is on its way); anyone else is told to let the owner know. Trying
 * again cannot help until credits come, so there is no retry here.
 */
export function ChatCreditsOut({
  className,
  textClassName,
}: {
  className: string
  textClassName: string
}) {
  const { t } = useTranslation()
  const [topUp, setTopUp] = useState(false)
  return (
    <div role="alert" className={className}>
      <p className={textClassName}>
        <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {t("ai.assistant.errors.credits_exhausted")}
      </p>
      <AiCreditsExhausted
        onTopUp={() => {
          setTopUp(true)
        }}
      />
      {topUp ? (
        <AiCreditTopupDialog
          onClose={() => {
            setTopUp(false)
          }}
        />
      ) : null}
    </div>
  )
}
