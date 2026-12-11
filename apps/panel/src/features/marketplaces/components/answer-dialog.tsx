import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { CountedField } from "@qticaret/admin-ui/patterns/field-counter"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { contactWarnings, useAnswerQuestion } from "@/features/marketplaces/finance-api"
import type { MarketplaceQuestion } from "@/features/marketplaces/finance-api"
import { errorText } from "@/lib/errors"

const P = "marketplaces.questions"

/**
 * "Yanıtla": the answer written and sent once (10–2000 characters, the
 * marketplace's limits; it reviews the answer before it shows and has no
 * edit). A phone, an e-mail or a link is warned of, not refused.
 */
export function AnswerDialog({
  channel,
  question,
  min,
  max,
  onClose,
}: {
  channel: MarketplaceChannel
  question: MarketplaceQuestion | null
  min: number
  max: number
  onClose: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [text, setText] = useState("")
  const answer = useAnswerQuestion(channel)
  const length = Array.from(text.trim()).length
  const warnings = contactWarnings(text)
  const close = () => {
    setText("")
    onClose()
  }
  return (
    <FormDialog
      open={question !== null}
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
      title={t(`${P}.answerTitle`)}
      description={question?.text ?? ""}
      dirty={text.trim() !== ""}
      saving={answer.isPending}
      submitLabel={t(`${P}.send`)}
      canSubmit={length >= min && length <= max}
      onSubmit={() => {
        if (!question) {
          return
        }
        answer.mutate(
          { id: question.id, text },
          {
            onSuccess: (result) => {
              toast.success(t(result.outcome === "sent" ? `${P}.sent` : `${P}.pending`))
              close()
            },
            onError: (error) => toast.error(errorText(t, error)),
          }
        )
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={id}>{t(`${P}.answerLabel`)}</Label>
        <CountedField count={length} max={max}>
          <Textarea
            id={id}
            rows={6}
            value={text}
            maxLength={max + 200}
            placeholder={t(`${P}.answerPlaceholder`)}
            onChange={(event) => {
              setText(event.target.value)
            }}
          />
        </CountedField>
        {/* The counter says the most; only a text short of the least needs words */}
        {length > 0 && length < min ? (
          <p className="-mt-0.5 text-xs text-destructive-text">{t(`${P}.tooShort`, { min })}</p>
        ) : null}
        {warnings.length > 0 ? (
          <p className="text-xs text-warning-text" role="status">
            {t(`${P}.contactWarning`, {
              kinds: warnings.map((kind) => t(`${P}.contact.${kind}`)).join(", "),
            })}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">{t(`${P}.reviewNote`)}</p>
      </div>
    </FormDialog>
  )
}
