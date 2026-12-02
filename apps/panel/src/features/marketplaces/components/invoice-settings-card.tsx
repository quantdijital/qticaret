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
  INVOICE_BY,
  INVOICE_DELIVERIES,
  invoiceSettingsQuery,
  useSaveInvoiceSettings,
} from "@/features/marketplaces/invoice-settings-api"
import type {
  InvoiceBy,
  InvoiceDelivery,
  InvoiceSettingsAnswer,
} from "@/features/marketplaces/invoice-settings-api"
import { errorText } from "@/lib/errors"

const F = "marketplaces.invoiceSettings"

const OPTION =
  "flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm has-[[data-state=checked]]:border-primary has-[[data-disabled]]:cursor-not-allowed has-[[data-disabled]]:opacity-60"

/**
 * "Fatura" of the channel (T-P7b): the shop invoices elsewhere (the number
 * and a PDF on the order) or our e-invoice does, its document going as a
 * link or a file. Orders abroad are invoiced elsewhere either way.
 */
export function InvoiceSettingsCard({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const answer = useQuery(invoiceSettingsQuery(channel))
  return (
    <SectionCard title={t(`${F}.title`)} description={t(`${F}.description`)}>
      {answer.isError ? (
        <ErrorState text={errorText(t, answer.error)} onRetry={() => void answer.refetch()} />
      ) : !answer.data ? (
        <LoadingRows rows={2} />
      ) : (
        <InvoiceForm
          key={`${answer.data.invoice_by}-${answer.data.invoice_delivery}`}
          channel={channel}
          answer={answer.data}
        />
      )}
    </SectionCard>
  )
}

function InvoiceForm({
  channel,
  answer,
}: {
  channel: MarketplaceChannel
  answer: InvoiceSettingsAnswer
}) {
  const { t } = useTranslation()
  const save = useSaveInvoiceSettings(channel)
  const [by, setBy] = useState<InvoiceBy>(answer.invoice_by)
  const [delivery, setDelivery] = useState<InvoiceDelivery>(answer.invoice_delivery)
  const dirty = by !== answer.invoice_by || delivery !== answer.invoice_delivery
  const usable = (each: InvoiceDelivery) =>
    answer.deliveries.includes(each) && (each !== "link" || answer.link_ready)
  return (
    <div className="flex flex-col gap-4">
      <LeaveGuard when={dirty && !save.isPending} />
      <RadioGroup
        value={by}
        aria-label={t(`${F}.title`)}
        onValueChange={(value) => {
          setBy(value as InvoiceBy)
        }}
        className="flex flex-col gap-2"
      >
        {INVOICE_BY.map((each) => (
          <label key={each} data-testid={`invoice-by-${each}`} className={OPTION}>
            <RadioGroupItem value={each} className="mt-0.5" />
            <span className="flex flex-col gap-1">
              <span className="font-medium">{t(`${F}.by.${each}`)}</span>
              <span className="text-[13px] text-muted-foreground">{t(`${F}.byHints.${each}`)}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
      {by === "ours" ? (
        <RadioGroup
          value={delivery}
          aria-label={t(`${F}.delivery`)}
          onValueChange={(value) => {
            setDelivery(value as InvoiceDelivery)
          }}
          className="flex flex-col gap-2 pl-6"
        >
          <span className="text-sm font-medium">{t(`${F}.delivery`)}</span>
          {INVOICE_DELIVERIES.map((each) => (
            <label key={each} data-testid={`invoice-delivery-${each}`} className={OPTION}>
              <RadioGroupItem value={each} disabled={!usable(each)} className="mt-0.5" />
              <span className="flex flex-col gap-1">
                <span className="font-medium">{t(`${F}.deliveries.${each}`)}</span>
                <span className="text-[13px] text-muted-foreground">
                  {!answer.deliveries.includes(each)
                    ? t(`${F}.unsupported`)
                    : usable(each)
                      ? t(`${F}.deliveryHints.${each}`)
                      : t(`${F}.linkNotReady`)}
                </span>
              </span>
            </label>
          ))}
        </RadioGroup>
      ) : null}
      <p className="text-[13px] text-muted-foreground">{t(`${F}.abroad`)}</p>
      {dirty ? (
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="cancel"
            disabled={save.isPending}
            onClick={() => {
              setBy(answer.invoice_by)
              setDelivery(answer.invoice_delivery)
            }}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={save.isPending}
            onClick={() => {
              save.mutate(
                { invoice_by: by, invoice_delivery: delivery },
                {
                  onSuccess: () => toast.success(t(`${F}.saved`)),
                  onError: (error) => toast.error(errorText(t, error)),
                }
              )
            }}
          >
            {t("common.save")}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
