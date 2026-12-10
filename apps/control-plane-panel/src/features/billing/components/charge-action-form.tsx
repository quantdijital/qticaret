import { Loader2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { PAYMENT_METHODS } from "@qticaret/types/control-plane"
import type { PaymentMethod } from "@qticaret/types/control-plane"
import { formatMoneyInput, parseMoneyInput } from "@qticaret/admin-ui/lib/money-input"
import { NumberField } from "@qticaret/admin-ui/patterns/number-field"
import { ReasonFields } from "@qticaret/admin-ui/patterns/reason-fields"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { RadioGroup, RadioGroupItem } from "@qticaret/admin-ui/ui/radio-group"
import { useChargeAction } from "@/features/billing/api"
import type { Charge, ChargeAction } from "@/features/billing/api"
import { money, periodText } from "@/features/billing/words"
import { errorText } from "@/lib/errors"
import { isStepUpCancelled } from "@/lib/step-up"

const REASON_MIN = 3

export type ChargeMode = ChargeAction["action"]

/**
 * One action on an open charge, in its row under the facts (Ek C16;
 * docs/18 §7, no dialog): "Ödendi" (day, method, reference), "Bağışla"
 * and void (reason), "Tutarı düzelt" (amount, reason); each behind a
 * step-up, its button naming the act. None of them has an undo on the
 * control plane, so the result says what was done and offers none.
 */
export function ChargeActionForm({
  tenantId,
  charge,
  today,
  mode,
  onClose,
  onDone,
}: {
  tenantId: string
  charge: Charge
  today: string
  mode: ChargeMode
  onClose: () => void
  onDone: (text: string) => void
}) {
  const { t } = useTranslation()
  const change = useChargeAction(tenantId, charge.id)
  const [paidOn, setPaidOn] = useState(today)
  const [method, setMethod] = useState<PaymentMethod>("bank_transfer")
  const [reference, setReference] = useState("")
  const [reason, setReason] = useState("")
  const [amount, setAmount] = useState(formatMoneyInput(charge.amount / 100))
  const [failure, setFailure] = useState<string | null>(null)
  const form = useRef<HTMLDivElement>(null)
  useEffect(() => {
    form.current?.querySelector<HTMLElement>("input, textarea")?.focus()
  }, [mode])
  const period = periodText(charge.period_start, charge.period_end)
  const cents = parseMoneyInput(amount)
  // The control plane's bound: not more than 60 days before the period it pays for
  const earliest = new Date(Date.parse(`${charge.period_start}T00:00:00Z`) - 60 * 86_400_000)
    .toISOString()
    .slice(0, 10)
  const input: ChargeAction =
    mode === "pay"
      ? { action: "pay", body: { paid_on: paidOn, method, reference: reference.trim() } }
      : mode === "amount"
        ? {
            action: "amount",
            body: { amount: Math.round((cents ?? 0) * 100), reason: reason.trim() },
          }
        : { action: mode, body: { reason: reason.trim() } }
  const ready =
    mode === "pay"
      ? paidOn !== "" && paidOn <= today && paidOn >= earliest
      : reason.trim().length >= REASON_MIN &&
        (mode !== "amount" || (cents !== null && Math.round(cents * 100) >= 1))
  const submit = () => {
    setFailure(null)
    change.mutate(input, {
      onSuccess: () => {
        onDone(t(`billing.actions.${mode}.doneFor`, { period }))
        onClose()
      },
      onError: (error) => {
        if (!isStepUpCancelled(error)) {
          setFailure(errorText(t, error))
        }
      },
    })
  }
  return (
    <section
      ref={form}
      aria-label={t(`billing.actions.${mode}.title`)}
      className="flex max-w-2xl flex-col gap-4 border-t pt-4"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !change.isPending) {
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold">{t(`billing.actions.${mode}.title`)}</h3>
        <p className="text-sm text-muted-foreground">
          {t(`billing.actions.${mode}.text`, {
            period,
            amount: money(charge.amount, charge.currency_code),
          })}
        </p>
      </div>
      {mode === "pay" ? (
        <>
          <div className="flex w-48 flex-col gap-1.5">
            <Label htmlFor={`${charge.id}-paid-on`}>{t("billing.charge.paidOn")}</Label>
            <Input
              id={`${charge.id}-paid-on`}
              type="date"
              min={earliest}
              max={today}
              value={paidOn}
              onChange={(event) => {
                setPaidOn(event.target.value)
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <p id={`${charge.id}-method-label`} className="text-sm font-medium">
              {t("billing.charge.method")}
            </p>
            <RadioGroup
              aria-labelledby={`${charge.id}-method-label`}
              value={method}
              onValueChange={(next) => {
                setMethod(next as PaymentMethod)
              }}
              className="flex flex-wrap gap-x-6 gap-y-2"
            >
              {PAYMENT_METHODS.map((each) => (
                <div key={each} className="flex items-center gap-2">
                  <RadioGroupItem id={`${charge.id}-method-${each}`} value={each} />
                  <Label htmlFor={`${charge.id}-method-${each}`} className="font-normal">
                    {t(`billing.method.${each}`)}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${charge.id}-reference`}>{t("billing.charge.reference")}</Label>
            <Input
              id={`${charge.id}-reference`}
              placeholder={t("common.placeholder.paymentReference")}
              maxLength={200}
              value={reference}
              onChange={(event) => {
                setReference(event.target.value)
              }}
            />
            <p className="text-[13px] text-muted-foreground">{t("billing.charge.referenceHelp")}</p>
          </div>
        </>
      ) : (
        <>
          {mode === "amount" ? (
            <div className="flex w-48 flex-col gap-1.5">
              <Label htmlFor={`${charge.id}-amount`}>{t("billing.charge.newAmount")}</Label>
              <NumberField
                id={`${charge.id}-amount`}
                min={0.01}
                decimals={2}
                suffix="₺"
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value)
                }}
              />
            </div>
          ) : null}
          {mode === "amount" ? (
            <p className="text-[13px] text-muted-foreground">{t("billing.charge.amountHelp")}</p>
          ) : null}
          <ReasonFields
            id={`${charge.id}-${mode}`}
            draft={{ reason, until: "" }}
            onChange={(next) => {
              setReason(next.reason)
            }}
            placeholder={t("common.placeholder.chargeReason")}
          />
        </>
      )}
      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={mode === "void" ? "destructive" : "default"}
          disabled={!ready || change.isPending}
          onClick={submit}
        >
          {change.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {t(`billing.actions.${mode}.submit`)}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="cancel"
          disabled={change.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
      </div>
    </section>
  )
}
