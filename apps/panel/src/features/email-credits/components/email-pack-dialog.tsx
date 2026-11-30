import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { useDiscardGuard } from "@qticaret/admin-ui/patterns/use-discard-guard"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { RadioGroup, RadioGroupItem } from "@qticaret/admin-ui/ui/radio-group"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { formatMinorMoney } from "@/features/ai/api/credits"
import { emailCreditsQuery, useRequestEmailPack } from "@/features/email-credits/api/email-credits"
import { errorText } from "@/lib/errors"

const E = "emailCredits"

/**
 * "Ek paket al" (docs/27 M2), as the AI credits' "Kredi yükle" is: the
 * packs as the server offers them (a name as plain text, its e-mails, its
 * price), one picked, a request sent with the pack's id alone. No payment
 * here: the platform's staff get in touch, the credits come once it is
 * paid. A refusal reads the packs again (a pack gone leaves the list).
 * "Vazgeç" is red as everywhere.
 */
export function EmailPackDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const credits = useQuery(emailCreditsQuery())
  const request = useRequestEmailPack()
  // A pick is no edit worth a "discard?" question: closing just closes
  const guard = useDiscardGuard(false)
  const packs = credits.data?.available ? credits.data.packs : []
  const [picked, setPicked] = useState<string | null>(null)
  const chosen = packs.some((pack) => pack.id === picked) ? picked : (packs[0]?.id ?? null)

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
      title={t(`${E}.dialog.title`)}
      description={t(`${E}.dialog.description`)}
      size="sm"
      dirty
      guard={guard}
      saving={request.isPending}
      canSubmit={chosen !== null}
      submitLabel={t(`${E}.dialog.submit`)}
      onSubmit={() => {
        if (chosen === null) {
          return
        }
        request.mutate(chosen, {
          onSuccess: () => {
            onClose()
          },
        })
      }}
    >
      <DialogBody>
        {packs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t(`${E}.noPacks`)}</p>
        ) : (
          <RadioGroup
            aria-label={t(`${E}.dialog.packs`)}
            value={chosen ?? ""}
            disabled={request.isPending}
            onValueChange={(value) => {
              setPicked(value)
              request.reset()
            }}
            className="gap-2"
          >
            {packs.map((pack) => (
              <label
                key={pack.id}
                className="flex cursor-pointer items-center gap-3 rounded-md border p-3 text-sm has-[[data-state=checked]]:border-primary"
              >
                <RadioGroupItem value={pack.id} />
                <span className="min-w-0 flex-1 break-words">{pack.name}</span>
                <span className="flex shrink-0 flex-col items-end text-xs">
                  <span className="text-muted-foreground tabular-nums">
                    {t(`${E}.dialog.packEmails`, {
                      count: pack.credits,
                      emails: formatCount(pack.credits),
                    })}
                  </span>
                  <span className="font-medium tabular-nums">
                    {formatMinorMoney(pack.amount, pack.currency)}
                  </span>
                </span>
              </label>
            ))}
          </RadioGroup>
        )}
        <div aria-live="polite">
          {request.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{errorText(t, request.error)}</AlertDescription>
            </Alert>
          ) : null}
        </div>
      </DialogBody>
    </FormDialog>
  )
}
