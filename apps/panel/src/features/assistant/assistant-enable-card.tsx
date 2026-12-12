import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useState } from "react"
import { X } from "lucide-react"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { AI_KEY, aiServicesQuery } from "@/features/ai/api/ai"
import { PLATFORM_SERVICE } from "@/features/ai/api/credits"
import { useSetFeature } from "@/features/settings/api/features"
import { errorText } from "@/lib/errors"
import { AssistantEnableConfirm } from "./assistant-enable-confirm"
import { AI_ASSISTANT_FLAG } from "./assistant-state"

const O = "ai.assistant.offer"

export interface AssistantEnableCardProps {
  /** Closes the card for good (the dashboard's invitation); left out: no close button. */
  onClose?: (() => void) | undefined
  className?: string
}

/**
 * Turning the AI chat on in one step (2026-12-03): what it does and what
 * is sent, in one honest paragraph, one button that asks the same
 * question as Settings › Yapay zekâ (`AssistantEnableConfirm`: where the
 * words go, how long they are kept) and then turns the shop's
 * `ai.assistant` on, and a link to Settings › Yapay zekâ for the rest.
 * Drawn for the owner only (`useAssistantOffer`); the server refuses
 * anyone else anyway (`permission-rules.ts`). With no service able to
 * run the chat (no credits, no key with tool calling) it says so and
 * offers no button.
 */
export function AssistantEnableCard({ onClose, className }: AssistantEnableCardProps) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const services = useQuery(aiServicesQuery())
  const toggle = useSetFeature()
  const [asking, setAsking] = useState(false)
  const ready = (services.data?.assistant_services?.length ?? 0) > 0
  const blocked = services.data !== undefined && !ready
  // The credits sentence only where the chat can run on them; a shop on its own key pays its service
  const onCredits = services.data?.assistant_services?.includes(PLATFORM_SERVICE) === true

  const enable = () => {
    toggle.mutate(
      { key: AI_ASSISTANT_FLAG, enabled: true },
      {
        onSuccess: () => {
          toast.success(t(`${O}.enabled`))
          void client.invalidateQueries({ queryKey: AI_KEY })
        },
        onError: (failure) => toast.error(errorText(t, failure)),
      }
    )
  }

  return (
    <section
      aria-labelledby="assistant-offer-title"
      data-slot="assistant-offer"
      className={cn(
        "flex flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-card",
        className
      )}
    >
      <div className="flex items-start gap-2">
        <AiSparkle className="mt-0.5 size-4 shrink-0" />
        <h2
          id="assistant-offer-title"
          className="min-w-0 flex-1 text-[15px] leading-6 font-semibold"
        >
          {t(`${O}.title`)}
        </h2>
        {onClose ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t(`${O}.close`)}
            onClick={onClose}
          >
            <X />
          </Button>
        ) : null}
      </div>
      <p className="text-sm leading-5 text-muted-foreground">
        {t(`${O}.text`)}
        {onCredits ? ` ${t(`${O}.credits`)}` : null}
      </p>
      {blocked ? <p className="text-sm leading-5">{t(`${O}.blocked`)}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {blocked ? null : (
          <Button
            type="button"
            size="sm"
            disabled={!ready || toggle.isPending}
            onClick={() => {
              setAsking(true)
            }}
          >
            {t(`${O}.enable`)}
          </Button>
        )}
        <Button asChild size="sm" variant="ghost">
          <Link to="/extensions/$id" params={{ id: "ai_assistant" }}>
            {t(`${O}.settings`)}
          </Link>
        </Button>
      </div>
      <AssistantEnableConfirm open={asking} onOpenChange={setAsking} onConfirm={enable} />
    </section>
  )
}
