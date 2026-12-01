import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { LeaveGuard } from "@qticaret/admin-ui/patterns/leave-guard"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { RadioGroup, RadioGroupItem } from "@qticaret/admin-ui/ui/radio-group"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import {
  FULFILLMENT_MODES,
  fulfillmentModeQuery,
  useSaveFulfillmentMode,
} from "@/features/marketplaces/fulfillment-mode-api"
import type {
  FulfillmentModeAnswer,
  FulfillmentMode,
} from "@/features/marketplaces/fulfillment-mode-api"
import { errorText } from "@/lib/errors"

const F = "marketplaces.fulfillmentMode"

/**
 * "Kargo yöntemi" of the channel (T-P7a): the marketplace's contracted
 * carrier (its label) or the shop's own. A way the channel does not take
 * yet is shown closed, with why.
 */
export function FulfillmentModeCard({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const answer = useQuery(fulfillmentModeQuery(channel))
  return (
    <SectionCard title={t(`${F}.title`)} description={t(`${F}.description`)}>
      {answer.isError ? (
        <ErrorState text={errorText(t, answer.error)} onRetry={() => void answer.refetch()} />
      ) : !answer.data ? (
        <LoadingRows rows={2} />
      ) : (
        <ModeForm key={answer.data.mode} channel={channel} answer={answer.data} />
      )}
    </SectionCard>
  )
}

function ModeForm({
  channel,
  answer,
}: {
  channel: MarketplaceChannel
  answer: FulfillmentModeAnswer
}) {
  const { t } = useTranslation()
  const save = useSaveFulfillmentMode(channel)
  const [mode, setMode] = useState<FulfillmentMode>(answer.mode)
  const dirty = mode !== answer.mode
  return (
    <div className="flex flex-col gap-4">
      <LeaveGuard when={dirty && !save.isPending} />
      <RadioGroup
        value={mode}
        aria-label={t(`${F}.title`)}
        onValueChange={(value) => {
          setMode(value as FulfillmentMode)
        }}
        className="flex flex-col gap-2"
      >
        {FULFILLMENT_MODES.map((each) => {
          const supported = answer.modes.includes(each)
          return (
            <label
              key={each}
              data-testid={`fulfillment-mode-${each}`}
              className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm has-[[data-state=checked]]:border-primary has-[[data-disabled]]:cursor-not-allowed has-[[data-disabled]]:opacity-60"
            >
              <RadioGroupItem value={each} disabled={!supported} className="mt-0.5" />
              <span className="flex flex-col gap-1">
                <span className="font-medium">{t(`${F}.modes.${each}`)}</span>
                <span className="text-[13px] text-muted-foreground">
                  {supported ? t(`${F}.hints.${each}`) : t(`${F}.unsupported`)}
                </span>
              </span>
            </label>
          )
        })}
      </RadioGroup>
      {dirty ? (
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="cancel"
            disabled={save.isPending}
            onClick={() => {
              setMode(answer.mode)
            }}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={save.isPending}
            onClick={() => {
              save.mutate(mode, {
                onSuccess: () => toast.success(t(`${F}.saved`)),
                onError: (error) => toast.error(errorText(t, error)),
              })
            }}
          >
            {t("common.save")}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
