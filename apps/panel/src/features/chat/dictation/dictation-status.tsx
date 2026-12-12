import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { LevelMeter } from "./dictation-button"
import type { DictationError } from "./use-dictation"
import type { WhisperError } from "./use-whisper-dictation"

const LINK =
  "shrink-0 rounded-sm text-xs font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"

/**
 * The line that replaces the box's hint while speech is taken: listening
 * (with the voice's level), the first model download (cancellable),
 * writing the words down, or why it stopped (a failed download offers a
 * retry). Nothing while none of these.
 */
export function DictationStatus({
  listening,
  meter,
  transcribing,
  download,
  error,
  onCancel,
  onRetry,
}: {
  listening: boolean
  meter: boolean
  transcribing: boolean
  /** The model's first download, in percent; null when none runs. */
  download: number | null
  error: DictationError | WhisperError | null
  onCancel: () => void
  onRetry: () => void
}) {
  const { t } = useTranslation()
  if (listening) {
    return (
      <span role="status" className="flex min-w-0 items-center gap-2 px-1.5 text-foreground">
        {meter ? <LevelMeter on /> : null}
        <span className="truncate max-md:hidden">{t("ai.chat.dictation.listening")}</span>
        <span className="truncate md:hidden">{t("ai.chat.dictation.listeningShort")}</span>
      </span>
    )
  }
  if (transcribing) {
    return (
      <span role="status" className="flex min-w-0 items-center gap-3 px-1.5 text-muted-foreground">
        <span className="truncate tabular-nums">
          {download === null
            ? t("ai.chat.dictation.transcribing")
            : t("ai.chat.dictation.downloading", { percent: download })}
        </span>
        <Button type="button" variant="cancel" size="xs" onClick={onCancel}>
          {t("ai.chat.dictation.cancel")}
        </Button>
      </span>
    )
  }
  if (error === null) {
    return null
  }
  // Wraps: what to do about it is the sentence's end, cut off on a phone (2026-12-12)
  return (
    <span role="alert" className="flex min-w-0 items-baseline gap-3 px-1.5">
      <span className="min-w-0 text-xs/4 text-destructive-text">
        {t(`ai.chat.dictation.errors.${error}`)}
      </span>
      {error === "model" ? (
        <button type="button" className={LINK} onClick={onRetry}>
          {t("ai.chat.dictation.retry")}
        </button>
      ) : null}
    </span>
  )
}
