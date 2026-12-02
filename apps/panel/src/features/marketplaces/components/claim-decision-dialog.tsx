import { useQuery } from "@tanstack/react-query"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { useDiscardGuard } from "@qticaret/admin-ui/patterns/use-discard-guard"
import { Checkbox } from "@qticaret/admin-ui/ui/checkbox"
import { Label } from "@qticaret/admin-ui/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import {
  CLAIM_REJECT_TEXT_MAX,
  claimReasonsQuery,
  useDecideClaim,
} from "@/features/marketplaces/claims-api"
import type { MarketplaceClaim } from "@/features/marketplaces/claims-api"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { errorText } from "@/lib/errors"

const C = "marketplaces.claims"

export type ClaimDecisionKind = "approve" | "reject"

/** The marketplace's reasons, the one picked, the shop's words to the buyer. */
function RejectFields({
  channel,
  reasonId,
  onReason,
  text,
  onText,
}: {
  channel: MarketplaceChannel
  reasonId: string
  onReason: (value: string) => void
  text: string
  onText: (value: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const reasons = useQuery(claimReasonsQuery(channel))
  if (reasons.isError) {
    return <ErrorState text={errorText(t, reasons.error)} onRetry={() => void reasons.refetch()} />
  }
  if (!reasons.data) {
    return <LoadingRows rows={2} />
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-reason`}>{t(`${C}.reason`)}</Label>
        <Select value={reasonId} onValueChange={onReason}>
          <SelectTrigger id={`${id}-reason`}>
            <SelectValue placeholder={t(`${C}.reasonPlaceholder`)} />
          </SelectTrigger>
          <SelectContent>
            {reasons.data.map((reason) => (
              <SelectItem key={reason.id} value={reason.id}>
                {reason.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-text`}>{t(`${C}.text`)}</Label>
        <Textarea
          id={`${id}-text`}
          value={text}
          maxLength={CLAIM_REJECT_TEXT_MAX}
          placeholder={t(`${C}.textPlaceholder`)}
          onChange={(event) => {
            onText(event.target.value)
          }}
        />
      </div>
    </div>
  )
}

/**
 * "Onayla" (back in stock or not) or "Reddet" (the marketplace's reason and
 * a text) for one claim; the claims job tells the marketplace (T-P8).
 */
export function ClaimDecisionDialog({
  channel,
  claim,
  kind,
  onClose,
}: {
  channel: MarketplaceChannel
  claim: MarketplaceClaim | null
  kind: ClaimDecisionKind
  onClose: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const decide = useDecideClaim(channel)
  const [restock, setRestock] = useState(true)
  const [reasonId, setReasonId] = useState("")
  const [text, setText] = useState("")
  const typed = text.trim()
  const reject = kind === "reject"
  const guard = useDiscardGuard(reject && (typed !== "" || reasonId !== ""))
  const close = () => {
    setRestock(true)
    setReasonId("")
    setText("")
    onClose()
  }
  const submit = () => {
    if (!claim) {
      return
    }
    decide.mutate(
      {
        id: claim.id,
        body: reject
          ? { decision: "reject", reason_id: reasonId, text: typed }
          : { decision: "approve", restock },
      },
      {
        onSuccess: () => {
          toast.success(t(`${C}.queued`))
          close()
        },
        onError: (error) => toast.error(errorText(t, error)),
      }
    )
  }
  return (
    <FormDialog
      open={claim !== null}
      onOpenChange={(open) => {
        if (!open) close()
      }}
      title={t(`${C}.${kind}Title`)}
      description={claim ? t(`${C}.orderNumber`, { number: claim.remote_order_number }) : ""}
      dirty
      guard={guard}
      saving={decide.isPending}
      canSubmit={!reject || (reasonId !== "" && typed !== "")}
      submitLabel={t(`${C}.${kind}`)}
      onSubmit={submit}
    >
      {reject ? (
        <RejectFields
          channel={channel}
          reasonId={reasonId}
          onReason={setReasonId}
          text={text}
          onText={setText}
        />
      ) : (
        <div className="flex items-start gap-2">
          <Checkbox
            id={`${id}-restock`}
            checked={restock}
            onCheckedChange={(value) => {
              setRestock(value === true)
            }}
          />
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-restock`}>{t(`${C}.restock`)}</Label>
            <p className="text-xs text-muted-foreground">{t(`${C}.restockHint`)}</p>
          </div>
        </div>
      )}
    </FormDialog>
  )
}
