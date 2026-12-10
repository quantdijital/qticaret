import { useState } from "react"
import { useTranslation } from "react-i18next"
import { InlineField } from "@qticaret/admin-ui/patterns/inline-field"
import { NumberField } from "@qticaret/admin-ui/patterns/number-field"
import { ReasonFields, reasonReady } from "@qticaret/admin-ui/patterns/reason-fields"
import type { Result } from "@qticaret/admin-ui/patterns/result-line"
import { Checkbox } from "@qticaret/admin-ui/ui/checkbox"
import { Label } from "@qticaret/admin-ui/ui/label"
import { useSetGrace } from "@/features/billing/api"
import type { Subscription } from "@/features/billing/api"
import { errorText } from "@/lib/errors"
import { isStepUpCancelled } from "@/lib/step-up"

const MAX_DAYS = 90

/**
 * The shop's grace days where they are read (adr/0061 §7 "mağaza
 * istisnasıyla", Ek C16; docs/18 §7): the plan's, or the shop's own with
 * the reason. Behind a step-up; it may restrict or free the shop at once,
 * which the editor says. The undo puts the grace back as it was.
 */
export function GraceField({
  tenantId,
  subscription: sub,
  editable,
  onDone,
}: {
  tenantId: string
  subscription: Subscription
  editable: boolean
  onDone: (result: Result) => void
}) {
  const { t } = useTranslation()
  const change = useSetGrace(tenantId)
  const start = () => ({
    own: sub.grace_days_override !== null,
    days: String(sub.grace_days_override ?? sub.grace_days),
    reason: sub.grace_override_reason ?? "",
  })
  const [draft, setDraft] = useState(start)
  const [failure, setFailure] = useState<string | null>(null)
  const days = Number.parseInt(draft.days, 10)
  const ready =
    !draft.own ||
    (Number.isInteger(days) &&
      days >= 0 &&
      days <= MAX_DAYS &&
      reasonReady({ reason: draft.reason, until: "" }, ""))
  const was = start()
  const changed =
    draft.own !== was.own || (draft.own && (draft.days !== was.days || draft.reason !== was.reason))
  const value =
    sub.grace_days_override === null
      ? t("billing.subscription.graceDays", { count: sub.grace_days })
      : t("billing.subscription.graceOwnDays", { count: sub.grace_days_override })
  const undo = () =>
    change.mutateAsync(
      sub.grace_days_override === null
        ? { grace_days: null }
        : { grace_days: sub.grace_days_override, reason: sub.grace_override_reason ?? "" }
    )
  return (
    <InlineField
      label={t("billing.subscription.grace")}
      value={value}
      hint={sub.grace_days_override === null ? null : sub.grace_override_reason}
      editable={editable}
      saveLabel={t("billing.grace.save")}
      canSave={ready && changed}
      saving={change.isPending}
      error={failure}
      onOpen={() => {
        setDraft(start())
        setFailure(null)
      }}
      preview={
        <p className="text-[13px] text-muted-foreground">
          {t("billing.grace.text", { days: sub.grace_days })}
        </p>
      }
      onSave={(close) => {
        setFailure(null)
        change.mutate(
          draft.own ? { grace_days: days, reason: draft.reason.trim() } : { grace_days: null },
          {
            onSuccess: () => {
              onDone({
                text: draft.own
                  ? t("billing.grace.doneOwn", { count: days })
                  : t("billing.grace.donePlan", { count: sub.grace_days }),
                undo,
              })
              close()
            },
            onError: (error) => {
              if (!isStepUpCancelled(error)) {
                setFailure(errorText(t, error))
              }
            },
          }
        )
      }}
    >
      <div className="flex items-center gap-2">
        <Checkbox
          id="grace-own"
          checked={draft.own}
          onCheckedChange={(next) => {
            setDraft({ ...draft, own: next === true })
          }}
        />
        <Label htmlFor="grace-own" className="font-normal">
          {t("billing.grace.own")}
        </Label>
      </div>
      {draft.own ? (
        <>
          <div className="flex w-40 flex-col gap-1.5">
            <Label htmlFor="grace-days">{t("billing.grace.days")}</Label>
            <NumberField
              id="grace-days"
              min={0}
              max={MAX_DAYS}
              suffix={t("billing.days")}
              value={draft.days}
              onChange={(event) => {
                setDraft({ ...draft, days: event.target.value })
              }}
            />
          </div>
          <ReasonFields
            id="grace"
            draft={{ reason: draft.reason, until: "" }}
            onChange={(next) => {
              setDraft({ ...draft, reason: next.reason })
            }}
            placeholder={t("common.placeholder.graceReason")}
          />
        </>
      ) : null}
    </InlineField>
  )
}
