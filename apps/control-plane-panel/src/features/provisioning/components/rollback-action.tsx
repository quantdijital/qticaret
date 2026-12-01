import { Undo2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useRunAction } from "@/features/provisioning/api"
import type { ProvisioningState } from "@/features/provisioning/api"
import { rollbackRule } from "@/features/provisioning/rules"
import type { TenantDetail } from "@/features/tenants/api"
import { errorText } from "@/lib/errors"
import { isStepUpCancelled } from "@/lib/step-up"

/**
 * "Önceki imaja dön" (F16, adr/0091 §5): asked first, with what it does
 * and does not do (images only, no data restored; the restore runbook for
 * the data), behind a step-up. Its steps follow on the "Kurulum" tab.
 */
export function RollbackAction({
  shop,
  state,
}: {
  shop: TenantDetail
  state: ProvisioningState | undefined
}) {
  const { t } = useTranslation()
  const run = useRunAction(shop.tenant.id)
  const [asking, setAsking] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const rule = rollbackRule(state, shop)
  const previous = state?.images?.previous ?? null
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="outline"
        className="w-full justify-start sm:w-auto sm:self-start"
        disabled={!rule.enabled || run.isPending}
        onClick={() => {
          setAsking(true)
        }}
      >
        <Undo2 aria-hidden="true" />
        {t("images.rollback")}
      </Button>
      <p className="text-[13px] text-muted-foreground">
        {rule.reason ? t(rule.reason) : t("images.hint")}
      </p>
      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("images.confirmTitle")}
        description={t("images.confirmText", {
          version: previous?.version ?? t("images.unknownVersion"),
        })}
        confirmLabel={t("images.rollback")}
        onConfirm={() => {
          setAsking(false)
          setFailure(null)
          run.mutate("rollback", {
            onSuccess: () => {
              toast.success(t("setup.started.rollback"))
            },
            onError: (error) => {
              if (!isStepUpCancelled(error)) {
                setFailure(errorText(t, error))
              }
            },
          })
        }}
      />
    </div>
  )
}
