import { useQuery } from "@tanstack/react-query"
import { Pause, Play } from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Button } from "@qticaret/admin-ui/ui/button"
import { RadioGroup, RadioGroupItem } from "@qticaret/admin-ui/ui/radio-group"
import { useCan } from "@/features/auth/api/staff"
import { pauseFaceOf, useChannelPause } from "@/features/marketplaces/channel-api"
import type { PauseMode } from "@/features/marketplaces/channel-api"
import { CHANNEL_NAMES } from "@/features/marketplaces/channels"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { statusQuery } from "@/features/marketplaces/listings-api"
import { errorText } from "@/lib/errors"

const P = "marketplaces.pause"
const MODES: readonly PauseMode[] = ["zero", "keep"]

/**
 * The shop's own pause on the Genel tab (adr/0092 §7): "Duraklat" asks
 * how (stock sent as 0 once, the safe default, or left as it is), "Sürdür"
 * asks before every line is sent again. A channel stopped by the plan or
 * by refused keys says so and offers nothing. Shown to those who may
 * change the shop's settings only; nothing until the account is bound.
 */
export function ChannelPauseCard({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const canWrite = useCan("settings")
  const status = useQuery(statusQuery(channel))
  const change = useChannelPause(channel)
  const [asking, setAsking] = useState<"pause" | "resume" | null>(null)
  const [mode, setMode] = useState<PauseMode>("zero")
  const labelId = useId()
  if (!canWrite || !status.data || status.data.bound === "none") {
    return null
  }
  const name = CHANNEL_NAMES[channel]
  const face = pauseFaceOf(status.data.state)

  const run = (input: { pause: true; mode: PauseMode } | { pause: false }) => {
    setAsking(null)
    change.mutate(input, {
      onSuccess: () => {
        toast.success(t(input.pause ? `${P}.paused` : `${P}.resumed`, { name }))
      },
      onError: (error) => toast.error(errorText(t, error)),
    })
  }

  return (
    <SectionCard title={t(`${P}.title`)} description={t(`${P}.description`, { name })}>
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          {t(`${P}.now.${status.data.state}`, { defaultValue: t(`${P}.now.stopped`) })}
        </p>
        {face === "running" ? (
          <Button
            type="button"
            variant="outline"
            disabled={change.isPending}
            onClick={() => {
              setMode("zero")
              setAsking("pause")
            }}
          >
            <Pause />
            {t(`${P}.pause`)}
          </Button>
        ) : face === "paused" ? (
          <Button
            type="button"
            disabled={change.isPending}
            onClick={() => {
              setAsking("resume")
            }}
          >
            <Play />
            {t(`${P}.resume`)}
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={asking === "pause"}
        onOpenChange={(open) => {
          if (!open) setAsking(null)
        }}
        title={t(`${P}.pauseTitle`, { name })}
        description={t(`${P}.pauseDescription`)}
        confirmLabel={t(`${P}.pauseConfirm`)}
        onConfirm={() => {
          run({ pause: true, mode })
        }}
      >
        <div className="flex flex-col gap-2">
          <span id={labelId} className="text-sm font-medium">
            {t(`${P}.modeLabel`)}
          </span>
          <RadioGroup
            aria-labelledby={labelId}
            value={mode}
            onValueChange={(next) => {
              setMode(next as PauseMode)
            }}
            className="grid gap-2"
          >
            {MODES.map((each) => (
              <label
                key={each}
                className="flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 transition-colors has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent"
              >
                <RadioGroupItem value={each} className="mt-0.5" />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-medium">{t(`${P}.modes.${each}`)}</span>
                  <span className="text-xs text-muted-foreground">
                    {t(`${P}.modeHints.${each}`)}
                  </span>
                </span>
              </label>
            ))}
          </RadioGroup>
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === "resume"}
        onOpenChange={(open) => {
          if (!open) setAsking(null)
        }}
        title={t(`${P}.resumeTitle`, { name })}
        description={t(`${P}.resumeDescription`)}
        confirmLabel={t(`${P}.resume`)}
        onConfirm={() => {
          run({ pause: false })
        }}
      />
    </SectionCard>
  )
}
