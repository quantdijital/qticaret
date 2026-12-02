import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import { useClosureAction } from "@/features/provisioning/api"
import type { ClosureAction } from "@/features/provisioning/api"
import { errorText } from "@/lib/errors"
import { isStepUpCancelled } from "@/lib/step-up"

const REASON_MIN = 3

/** What each action asks: the slug typed again (not to reopen), a reason (not to delete). */
const ASKS: Record<ClosureAction, { confirm: boolean; reason: boolean }> = {
  close: { confirm: true, reason: true },
  reopen: { confirm: false, reason: true },
  "remove-setup": { confirm: true, reason: false },
  purge: { confirm: true, reason: false },
}

/** The i18n keys' segment of each action. */
const KEY: Record<ClosureAction, string> = {
  close: "close",
  reopen: "reopen",
  "remove-setup": "remove",
  purge: "purge",
}

/**
 * F16.11: one dialog for the closing's actions. The shop's address typed
 * exactly (the control plane checks it again), the reason when one is
 * kept, then a step-up; the run follows on the "Kurulum" tab.
 */
export function ClosureDialog({
  tenantId,
  slug,
  action,
  onClose,
}: {
  tenantId: string
  slug: string
  action: ClosureAction
  onClose: () => void
}) {
  const { t } = useTranslation()
  const change = useClosureAction(tenantId)
  const asks = ASKS[action]
  const key = KEY[action]
  const [confirm, setConfirm] = useState("")
  const [reason, setReason] = useState("")
  const [failure, setFailure] = useState<string | null>(null)
  const confirmed = !asks.confirm || confirm.trim() === slug
  const explained = !asks.reason || reason.trim().length >= REASON_MIN
  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
      title={t(`closure.${key}.title`)}
      description={t(`closure.${key}.text`)}
      dirty={confirm !== "" || reason !== ""}
      saving={change.isPending}
      canSubmit={confirmed && explained}
      submitLabel={t(`closure.${key}.submit`)}
      // Closing, removing a setup and deleting for good: filled red; reopening is not
      destructive={action !== "reopen"}
      onSubmit={() => {
        setFailure(null)
        change.mutate(
          {
            action,
            ...(asks.confirm ? { confirm: confirm.trim() } : {}),
            ...(asks.reason ? { reason: reason.trim() } : {}),
          },
          {
            onSuccess: () => {
              toast.success(t(`closure.${key}.done`))
              onClose()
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
      <DialogBody>
        {asks.confirm ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="closure-confirm">{t("closure.confirmLabel", { slug })}</Label>
            <Input
              id="closure-confirm"
              autoComplete="off"
              spellCheck={false}
              placeholder={slug}
              value={confirm}
              onChange={(event) => {
                setConfirm(event.target.value)
              }}
            />
          </div>
        ) : null}
        {asks.reason ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="closure-reason">{t("closure.reason")}</Label>
            <Textarea
              id="closure-reason"
              rows={3}
              maxLength={500}
              placeholder={t("closure.reasonPlaceholder")}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value)
              }}
            />
          </div>
        ) : null}
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : null}
      </DialogBody>
    </FormDialog>
  )
}
