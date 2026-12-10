import { useQuery } from "@tanstack/react-query"
import { ArrowRight } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import type { LimitKey } from "@qticaret/types/control-plane"
import { InlineField } from "@qticaret/admin-ui/patterns/inline-field"
import type { Result } from "@qticaret/admin-ui/patterns/result-line"
import { plansQuery } from "@/features/packages/api"
import type { Plan } from "@/features/packages/api"
import { NO_PACKAGE, PackagePicker } from "@/features/packages/components/package-picker"
import { limitText, priceText } from "@/features/packages/format"
import type { TenantDetail } from "@/features/tenants/api"
import { useAssignPlan } from "@/features/tenants/mutations"
import { errorText } from "@/lib/errors"
import { isStepUpCancelled } from "@/lib/step-up"

/** Each limit whose plan value the choice changes: before and after (null: no limit). */
function limitChanges(
  shop: Pick<TenantDetail, "limits">,
  chosen: Plan | null
): { key: LimitKey; from: number | null | undefined; to: number | null | undefined }[] {
  return shop.limits
    .map((limit) => ({
      key: limit.key,
      from: limit.package,
      to: chosen ? chosen.limits[limit.key] : undefined,
    }))
    .filter((change) => change.from !== change.to)
}

/** What the change does to the limits, read before saving. */
function LimitDiff({ shop, chosen }: { shop: TenantDetail; chosen: Plan | null }) {
  const { t } = useTranslation()
  const changes = limitChanges(shop, chosen)
  return (
    <div className="flex flex-col gap-2 rounded-md border bg-muted/40 p-3 text-sm">
      {changes.length === 0 ? (
        <p className="text-muted-foreground">{t("plan.diff.same")}</p>
      ) : (
        <ul className="flex flex-col gap-1" aria-label={t("plan.diff.label")}>
          {changes.map((change) => (
            <li key={change.key} className="flex flex-wrap items-center gap-x-2">
              <span className="min-w-36">{t(`limits.keys.${change.key}`)}</span>
              <span className="text-muted-foreground tabular-nums">
                {limitText(t, change.key, change.from)}
              </span>
              <ArrowRight aria-label={t("plan.diff.to")} className="size-3.5" />
              <span className="font-medium tabular-nums">
                {limitText(t, change.key, change.to)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[13px] text-muted-foreground">
        {shop.overrides.length > 0 ? t("plan.diff.overridesStay") : null} {t("plan.dialogText")}
      </p>
    </div>
  )
}

/**
 * The shop's plan where it is read (owner, operator; docs/18 §7 "Yerinde
 * düzenleme"): the plans on sale (an archived one only for the shop
 * already on it) and, before saving, each limit that changes with its
 * value before and after. Saved, the result line says so with an undo
 * that puts the old plan back, behind the same step-up.
 */
export function PlanField({
  shop,
  editable,
  onDone,
}: {
  shop: TenantDetail
  editable: boolean
  onDone: (result: Result) => void
}) {
  const { t } = useTranslation()
  const plans = useQuery({ ...plansQuery(), enabled: editable })
  const assign = useAssignPlan(shop.tenant.id)
  const current = shop.package?.id ?? NO_PACKAGE
  const [chosen, setChosen] = useState(current)
  const [failure, setFailure] = useState<string | null>(null)
  const list = plans.data?.plans ?? []
  const plan = list.find((each) => each.id === chosen) ?? null
  const before = shop.package?.id ?? null
  return (
    <InlineField
      label={t("billing.subscription.package")}
      value={shop.package?.name ?? t("plan.none")}
      hint={shop.package ? priceText(t, shop.package) : t("plan.noneText")}
      editable={editable}
      saveLabel={t("plan.save")}
      canSave={chosen !== current && plans.isSuccess}
      saving={assign.isPending}
      error={failure}
      onOpen={() => {
        setChosen(current)
        setFailure(null)
      }}
      preview={chosen === current ? null : <LimitDiff shop={shop} chosen={plan} />}
      onSave={(close) => {
        setFailure(null)
        assign.mutate(chosen === NO_PACKAGE ? null : chosen, {
          onSuccess: () => {
            onDone({
              text: t("plan.changed", { name: plan?.name ?? t("plan.none") }),
              undo: () => assign.mutateAsync(before),
            })
            close()
          },
          onError: (error) => {
            if (!isStepUpCancelled(error)) {
              setFailure(errorText(t, error))
            }
          },
        })
      }}
    >
      <p id="plan-choice-label" className="sr-only">
        {t("billing.subscription.package")}
      </p>
      <PackagePicker
        id="plan-choice"
        plans={list}
        value={chosen}
        current={shop.package?.id ?? null}
        onChange={setChosen}
      />
    </InlineField>
  )
}
