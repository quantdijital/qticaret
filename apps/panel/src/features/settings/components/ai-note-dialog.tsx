import { useForm, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import { noteLength } from "@/features/settings/api/ai-notes"

const C = "ai.notes"

/**
 * One shop note in the standard form dialog: its text, counted to the
 * server's limit, with the line that no personal data goes in. The server
 * folds its whitespace and checks it again (personal data refused).
 */
export function AiNoteDialog({
  initial,
  editing,
  max,
  saving,
  onSave,
  onClose,
}: {
  /** The text to start from: the note's, an example's, or empty. */
  initial: string
  /** Whether an existing note is changed (the title says so). */
  editing: boolean
  max: number
  saving: boolean
  onSave: (text: string) => Promise<boolean>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const form = useForm<{ text: string }>({ defaultValues: { text: initial } })
  const { errors, isDirty } = form.formState
  const text = useWatch({ control: form.control, name: "text" })
  const length = noteLength(text.trim())

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
      title={t(editing ? `${C}.editTitle` : `${C}.addTitle`)}
      description={t(`${C}.dialogDescription`)}
      size="sm"
      dirty={isDirty || (!editing && initial !== "")}
      saving={saving}
      onSubmit={() => {
        void form.handleSubmit(async (fields) => {
          if (await onSave(fields.text.trim())) {
            onClose()
          }
        })()
      }}
    >
      <DialogBody>
        <div className="flex flex-col gap-2">
          <Label htmlFor="ai-note-text">{t(`${C}.label`)}</Label>
          <Textarea
            id="ai-note-text"
            rows={3}
            placeholder={t(`${C}.placeholder`)}
            aria-invalid={errors.text ? true : undefined}
            aria-describedby="ai-note-text-hint"
            {...form.register("text", {
              validate: (value) => {
                const trimmed = value.trim()
                if (trimmed === "") {
                  return t(`${C}.required`)
                }
                return noteLength(trimmed) <= max || t(`${C}.tooLong`, { max })
              },
            })}
          />
          <div
            id="ai-note-text-hint"
            className="flex items-start justify-between gap-3 text-xs text-muted-foreground"
          >
            <span className={errors.text ? "text-destructive" : undefined}>
              {errors.text?.message ?? t(`${C}.privacy`)}
            </span>
            <span
              className={
                length > max ? "shrink-0 text-destructive tabular-nums" : "shrink-0 tabular-nums"
              }
            >
              {t(`${C}.count`, { count: length, max })}
            </span>
          </div>
        </div>
      </DialogBody>
    </FormDialog>
  )
}
