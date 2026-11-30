import { useQuery } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { promotionsQuery } from "@/features/promotions/api/promotions"
import type { AutomationKey } from "@/features/settings/api/automations"
import { useSaveAutomationSettings } from "@/features/settings/api/automations"
import type { AutomationSettings } from "@/features/settings/api/sections"
import { choicesWith } from "@/features/settings/automation-params"
import type {
  AutomationCouponField,
  AutomationParamSpec,
} from "@/features/settings/automation-params"
import { errorText } from "@/lib/errors"

const A = "settings.marketing.automations"
const NO_COUPON = "none"

/** Active coupon promotions a customer types in: what an automation may hand out. */
function useCoupons() {
  const list = useQuery({ ...promotionsQuery(), retry: false })
  return (list.data?.promotions ?? []).filter(
    (promotion) => promotion.status === "active" && !promotion.is_automatic && promotion.code
  )
}

/**
 * One automation's settings (delay, days, percent, coupon) under its row:
 * changed in a draft, saved with "Kaydet", dropped with "Vazgeç".
 */
export function AutomationParams({
  automation,
  spec,
  values,
}: {
  automation: AutomationKey
  spec: AutomationParamSpec
  values: AutomationSettings
}) {
  const { t } = useTranslation()
  const save = useSaveAutomationSettings()
  const coupons = useCoupons()
  const [draft, setDraft] = useState<Partial<AutomationSettings>>({})
  const current = { ...values, ...draft }
  const dirty = Object.keys(draft).length > 0
  const id = `automation-${automation}`
  const amount = current[spec.field]
  const couponField: AutomationCouponField | undefined = spec.coupon
  const couponId = couponField ? current[couponField] : null
  const choiceText = (value: number) =>
    spec.unit === "hours" && value === 0
      ? t(`${A}.params.now`)
      : t(`${A}.params.${spec.unit}`, { count: value })
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        save.mutate(draft, {
          onSuccess: () => {
            setDraft({})
            toast.success(t(`${A}.saved`))
          },
          onError: (failure) => toast.error(errorText(t, failure)),
        })
      }}
    >
      <div className="flex flex-col gap-1.5">
        <span id={`${id}-amount`} className="text-xs font-medium">
          {t(`${A}.params.${spec.label}`)}
        </span>
        <Select
          value={String(amount)}
          onValueChange={(next) => {
            setDraft((was) => ({ ...was, [spec.field]: Number(next) }))
          }}
        >
          <SelectTrigger className="w-44" aria-labelledby={`${id}-amount`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {choicesWith(spec.choices, amount).map((value) => (
              <SelectItem key={value} value={String(value)}>
                {choiceText(value)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {couponField ? (
        <div className="flex flex-col gap-1.5">
          <span id={`${id}-coupon`} className="text-xs font-medium">
            {t(`${A}.params.coupon`)}
          </span>
          <Select
            value={couponId ?? NO_COUPON}
            onValueChange={(next) => {
              setDraft((was) => ({ ...was, [couponField]: next === NO_COUPON ? null : next }))
            }}
          >
            <SelectTrigger className="w-56" aria-labelledby={`${id}-coupon`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_COUPON}>{t(`${A}.params.noCoupon`)}</SelectItem>
              {coupons.map((promotion) => (
                <SelectItem key={promotion.id} value={promotion.id}>
                  {promotion.code}
                </SelectItem>
              ))}
              {/* A coupon ended or turned off since it was chosen: kept, named as such */}
              {couponId && !coupons.some((promotion) => promotion.id === couponId) ? (
                <SelectItem value={couponId}>{t(`${A}.params.unavailableCoupon`)}</SelectItem>
              ) : null}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <div className="flex gap-2">
        {dirty ? (
          <Button
            type="button"
            variant="cancel"
            disabled={save.isPending}
            onClick={() => {
              setDraft({})
            }}
          >
            {t("common.cancel")}
          </Button>
        ) : null}
        <Button type="submit" disabled={!dirty || save.isPending}>
          {save.isPending ? <Loader2 className="animate-spin" /> : null}
          {t("common.save")}
        </Button>
      </div>
    </form>
  )
}
