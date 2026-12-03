import { useState } from "react"
import type { CSSProperties, ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { AiSkeletonLines } from "@qticaret/admin-ui/ui/ai-working"
import { ToggleGroup, ToggleGroupItem } from "@qticaret/admin-ui/ui/toggle-group"
import { AiCandidates } from "@/features/ai/components/ai-candidates"
import { AiTryOthers } from "@/features/ai/components/ai-try-others"
import { AiCreditsExhausted } from "@/features/ai/components/ai-credits-exhausted"
import { aiFailureText, failureCodeOf, serviceName } from "@/features/ai/failure-text"
import type { AiSuggestionState } from "@/features/ai/use-ai-suggestion"

const placeStyle = (at: number) => ({ "--ai-i": Math.min(at, 12) }) as CSSProperties

export interface AiSuggestionBoxProps {
  state: AiSuggestionState
  /** The task's ready options (`short`); none: no row. Never free text. */
  options?: readonly string[] | undefined
  option?: string | undefined
  onOption?: ((option: string) => void) | undefined
  /** "Kullan": with several candidates, the picked one is handed over; otherwise nothing. */
  onUse: (candidate?: string) => void
  /** With several candidates: "Hepsini ekle" takes them all (a list field); left out, no button. */
  onUseAll?: (() => void) | undefined
  onRetry: () => void
  onTryWith: (service: string) => void
  onDismiss: () => void
  /** The credits ran out: the owner's "Kredi yükle" opens the caller's top-up dialog; left out: no button. */
  onTopUp?: (() => void) | undefined
  /** A structured suggestion (a product card) drawn by its task; left out: the text, line by line. */
  preview?: ReactNode
}

/**
 * A suggestion and what to do with it (adr/0071 §13): the text, whose it
 * is ("Yapay zekâ önerisi · DeepSeek"), and Kullan / Yeniden dene /
 * Vazgeç. Several candidates (adr/0074 §4) are a radio list, the first
 * picked; "Kullan" takes the picked one. A refusal or a failure says why
 * in a sentence; "Başka servisle dene" only when the backend named other
 * services, and only on a click.
 */
export function AiSuggestionBox(props: AiSuggestionBoxProps) {
  const {
    state,
    options = [],
    option,
    onOption,
    onUse,
    onUseAll,
    onRetry,
    onTryWith,
    onDismiss,
    preview,
    onTopUp,
  } = props
  const { t } = useTranslation()
  // The pick belongs to one suggestion: a new one starts at its first candidate
  const [picked, setPicked] = useState<{ id: string; text: string } | null>(null)
  const busy = state.status === "loading"
  const alternatives =
    state.status === "refused" || state.status === "error" ? state.alternatives : []
  const suggestion = state.status === "suggestion" ? state.suggestion : null
  const candidates = suggestion?.candidates ?? []
  const several = candidates.length > 1
  const chosen =
    suggestion && picked?.id === suggestion.id && candidates.includes(picked.text)
      ? picked.text
      : (candidates[0] ?? "")

  return (
    <div className="flex flex-col gap-3" data-slot="ai-suggestion-box">
      {options.length > 0 && onOption ? (
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={option ?? ""}
          disabled={busy}
          aria-label={t("ai.suggest.option")}
          onValueChange={(next) => {
            if (next && next !== option) {
              onOption(next)
            }
          }}
          className="w-full"
        >
          {options.map((each) => (
            <ToggleGroupItem key={each} value={each} className="flex-1">
              {t(`ai.options.${each}`, { defaultValue: each })}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      ) : null}

      <div role="status" aria-live="polite" aria-busy={busy} className="flex flex-col gap-2">
        {state.status === "loading" || state.status === "idle" ? (
          <>
            <span className="sr-only">{t("ai.suggest.loading")}</span>
            {/* The words to come: bars a light in the AI palette passes over */}
            <AiSkeletonLines />
          </>
        ) : null}
        {state.status === "suggestion" ? (
          <>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <AiSparkle className="size-3.5" />
              {t("ai.suggest.from", { name: serviceName(t, state.suggestion.service) })}
            </p>
            {/* A long text (a product description) scrolls inside, reachable by keyboard;
                its lines are paragraphs, shown apart as the editor will show them */}
            <div
              tabIndex={0}
              data-scroll-area="y"
              className="ai-reveal-block flex max-h-[40vh] flex-col gap-2 overflow-x-hidden overflow-y-auto rounded-md border bg-muted/40 px-3 py-2 text-sm break-words focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {several ? (
                <AiCandidates
                  candidates={candidates}
                  value={chosen}
                  onChange={(text) => {
                    setPicked({ id: state.suggestion.id, text })
                  }}
                />
              ) : (
                (preview ??
                state.suggestion.text.split("\n").map((line, index) => (
                  // The lines come in one after another as the box opens (docs/18 §4.6)
                  <p key={index} className="ai-reveal-seg" style={placeStyle(index)}>
                    {line}
                  </p>
                )))
              )}
            </div>
            <p className="text-xs text-muted-foreground">{t("ai.suggest.note")}</p>
          </>
        ) : null}
        {state.status === "refused" ? <p className="text-sm">{t("ai.suggest.refused")}</p> : null}
        {state.status === "error" ? (
          <p className="text-sm text-destructive">
            {aiFailureText(t, state.failure, state.service)}
          </p>
        ) : null}
        {state.status === "error" && failureCodeOf(state.failure) === "ai.credits_exhausted" ? (
          <AiCreditsExhausted onTopUp={onTopUp} />
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        {state.status === "suggestion" ? (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              if (several) {
                onUse(chosen)
              } else {
                onUse()
              }
            }}
          >
            {t("ai.suggest.use")}
          </Button>
        ) : null}
        {state.status === "suggestion" && several && onUseAll ? (
          <Button type="button" size="sm" variant="outline" onClick={onUseAll}>
            {t("ai.suggest.useAll")}
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onRetry}>
          {t("ai.suggest.retry")}
        </Button>
        <Button type="button" size="sm" variant="cancel" onClick={onDismiss}>
          {t("ai.suggest.dismiss")}
        </Button>
      </div>

      <AiTryOthers services={alternatives} onTryWith={onTryWith} className="border-t pt-3" />
    </div>
  )
}
