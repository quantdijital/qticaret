import { Mic, Square } from "lucide-react"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@qticaret/admin-ui/ui/tooltip"
import { LEVEL_BARS, useMicLevel } from "./use-mic-level"

/**
 * The voice's level while listening: a few bars that rise with it, in
 * the text's own colour. Their heights follow the microphone frame by
 * frame (`--bar-n`), not an animation of their own.
 */
export function LevelMeter({ on }: { on: boolean }) {
  const { t } = useTranslation()
  const ref = useMicLevel(on)
  return (
    <span
      ref={ref}
      role="img"
      aria-label={t("ai.chat.dictation.level")}
      data-slot="dictation-level"
      className="flex h-4 shrink-0 items-center gap-[3px]"
    >
      {Array.from({ length: LEVEL_BARS }, (_, bar) => (
        <span
          key={bar}
          className="w-[3px] rounded-full bg-foreground"
          style={{ height: `calc(4px + var(--bar-${String(bar)}, 0) * 12px)` }}
        />
      ))}
    </span>
  )
}

/**
 * The composer's microphone: a tap starts listening (the browser asks for
 * the microphone then, not before), another ends it. Larger on a phone,
 * where it is a thumb's target.
 */
export function DictationButton({
  listening,
  disabled,
  onStart,
  onStop,
}: {
  listening: boolean
  disabled?: boolean
  onStart: () => void
  onStop: () => void
}) {
  const { t } = useTranslation()
  const label = t(listening ? "ai.chat.dictation.stop" : "ai.chat.dictation.start")
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant={listening ? "secondary" : "ghost"}
            size="icon-sm"
            aria-label={label}
            aria-pressed={listening}
            data-slot="dictation-button"
            disabled={disabled}
            className={cn(
              "size-8 shrink-0 rounded-full max-md:size-11",
              !listening && "text-muted-foreground hover:text-foreground"
            )}
            onClick={listening ? onStop : onStart}
          >
            {listening ? (
              <Square aria-hidden="true" className="size-3.5 fill-current" />
            ) : (
              <Mic aria-hidden="true" className="max-md:size-5" />
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
