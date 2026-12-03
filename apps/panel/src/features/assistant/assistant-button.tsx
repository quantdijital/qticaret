import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Kbd, KbdGroup } from "@qticaret/admin-ui/ui/kbd"
import { Popover, PopoverContent, PopoverTrigger } from "@qticaret/admin-ui/ui/popover"
import { AssistantEnableCard } from "./assistant-enable-card"
import { useAssistantOffer } from "./assistant-offer"
import { useAssistant } from "./assistant-state"

/**
 * The top bar's ✨ "Yardımcı" (adr/0079 §9): opens and closes the panel, as
 * ⌘J does. With the flag off the owner gets the same button opening the
 * card that turns it on (2026-12-03); anyone else, none.
 */
export function AssistantButton() {
  const { t } = useTranslation()
  const assistant = useAssistant()
  const offer = useAssistantOffer()
  if (!assistant.enabled) {
    return offer ? (
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" className="h-9">
            <Sparkles aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">{t("ai.assistant.open")}</span>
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
      variant={assistant.open ? "secondary" : "outline"}
      className="h-9"
      aria-pressed={assistant.open}
      aria-keyshortcuts="Meta+J Control+J"
      onClick={assistant.toggle}
    >
      <AiSparkle />
      <span className="sr-only sm:not-sr-only">{t("ai.assistant.open")}</span>
      <KbdGroup className="hidden lg:inline-flex" aria-hidden="true">
        <Kbd>⌘</Kbd>
        <Kbd>J</Kbd>
      </KbdGroup>
    </Button>
  )
}
