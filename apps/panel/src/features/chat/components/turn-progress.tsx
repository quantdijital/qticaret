import { useTranslation } from "react-i18next"
import type { ChatStep } from "../api/types"
import { ChainOfThoughtLive } from "../elements/chain-of-thought"
import { finishedSteps } from "../steps"

/**
 * A turn on its way: the steps done, small and muted, then the one going
 * on with a turning mark ("Satış raporu okunuyor…"). Before any step:
 * "Düşünüyor…". The words are the server's, never the model's.
 */
export function TurnProgress({ steps }: { steps: readonly ChatStep[] }) {
  const { t } = useTranslation()
  return (
    <ChainOfThoughtLive
      steps={finishedSteps(steps)}
      current={steps[steps.length - 1]?.label ?? t("ai.chat.thinking")}
    />
  )
}
