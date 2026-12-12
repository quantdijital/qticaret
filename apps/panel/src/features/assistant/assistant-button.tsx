import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Kbd, KbdGroup } from "@qticaret/admin-ui/ui/kbd"
import { Popover, PopoverContent, PopoverTrigger } from "@qticaret/admin-ui/ui/popover"
import { AssistantEnableCard } from "./assistant-enable-card"
import { useAssistantOffer } from "./assistant-offer"
import { useAssistant } from "./assistant-state"
import "./assistant-button.css"

// A pill with the AI palette as its rim (assistant-button.css); the top bar's width decides
// the words: the mark alone when narrow, its name, then ⌘J once there is room
const PILL = "assistant-pill h-8 gap-1.5 rounded-full px-2.5 @3xl/topbar:px-3"
const LABEL = "sr-only @3xl/topbar:not-sr-only"

/**
 * The top bar's "Yardımcı" (adr/0079 §9): opens and closes the panel, as
 * ⌘J does. With the flag off the owner gets the same button opening the
 * card that turns it on (2026-12-03); anyone else, none. Its sizes answer
 * the top bar's container (`@container/topbar`).
 */
export function AssistantButton() {
  const { t } = useTranslation()
  const assistant = useAssistant()
  const offer = useAssistantOffer()
  if (!assistant.enabled) {
    return offer ? (
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" className={PILL}>
            <AiSparkle />
            <span className={LABEL}>{t("ai.assistant.open")}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] p-0">
          <AssistantEnableCard className="border-0 shadow-none" />
        </PopoverContent>
      </Popover>
    ) : null
  }
  return (
    <Button
      type="button"
      variant="ghost"
      className={PILL}
      aria-pressed={assistant.open}
      aria-keyshortcuts="Meta+J Control+J"
      onClick={assistant.toggle}
    >
      <AiSparkle />
      <span className={LABEL}>{t("ai.assistant.open")}</span>
      <KbdGroup className="hidden @5xl/topbar:inline-flex" aria-hidden="true">
        <Kbd>⌘</Kbd>
        <Kbd>J</Kbd>
      </KbdGroup>
    </Button>
  )
}
