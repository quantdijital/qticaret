import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { InlineConfirm } from "@qticaret/admin-ui/patterns/inline-confirm"
import type { Result } from "@qticaret/admin-ui/patterns/result-line"
import { useMoveStatus } from "@/features/tenants/mutations"
import type { StatusMove } from "@/features/tenants/mutations"
import { errorText } from "@/lib/errors"
import { isStepUpCancelled } from "@/lib/step-up"

const BACK: Record<StatusMove, StatusMove> = { suspend: "resume", resume: "suspend" }

/**
 * A suspension or its end, asked under the page's header where it was
 * started (docs/18 §7 "Satır içi onay"; no dialog): what it does, the
 * reason, then the step-up. Done, the page's result line says it with an
 * undo that is the opposite move on the record, its reason saying so;
 * the line says the plan document may already have gone to the shop.
 */
export function StatusMoveStrip({
  tenantId,
  name,
  move,
  onClose,
  onDone,
}: {
  tenantId: string
  name: string
  move: StatusMove
  onClose: () => void
  onDone: (result: Result) => void
}) {
  const { t } = useTranslation()
  const change = useMoveStatus(tenantId)
  const [failure, setFailure] = useState<string | null>(null)
  const undo = async () => {
    try {
      await change.mutateAsync({ move: BACK[move], reason: t(`statusMove.${move}.undoReason`) })
      toast.success(t(`statusMove.${move}.undone`, { name }))
    } catch (error) {
      if (!isStepUpCancelled(error)) {
        toast.error(errorText(t, error))
      }
      throw error
    }
  }
  return (
    <InlineConfirm
      title={t(`statusMove.${move}.title`, { name })}
      text={
        <>
          <p>{t(`statusMove.${move}.text`)}</p>
          <p className="mt-1">{t("statusMove.reasonHelp")}</p>
        </>
      }
      tone={move === "suspend" ? "destructive" : "default"}
      reasonPlaceholder={t(
        move === "suspend" ? "common.placeholder.suspendReason" : "common.placeholder.resumeReason"
      )}
      confirmLabel={t(`statusMove.${move}.submit`)}
      pending={change.isPending}
      error={failure}
      onCancel={onClose}
      onConfirm={(reason) => {
        setFailure(null)
        change.mutate(
          { move, reason },
          {
            onSuccess: () => {
              onDone({ text: t(`statusMove.${move}.done`, { name }), undo })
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
    />
  )
}
