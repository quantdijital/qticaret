import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SUPPORT_BODY_MAX, SUPPORT_SUBJECT_MAX } from "@qticaret/types/control-plane"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { Input } from "@qticaret/admin-ui/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import { errorText } from "@/lib/errors"
import { SUPPORT_CATEGORIES, useCreateSupportRequest } from "./api"
import type { SupportCategory, SupportSummary } from "./api"
import { newRequestIssues } from "./issues"

const S = "supportDesk"

/**
 * "Yeni talep" (owner, Settings › Destek): a subject, what it is about and
 * the message, plain text. No attachment: a screenshot is described in
 * words or sent once staff ask for it. Sent, the new request opens.
 */
export function NewRequestDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (request: SupportSummary) => void
}) {
  const { t } = useTranslation()
  const create = useCreateSupportRequest()
  const [subject, setSubject] = useState("")
  const [category, setCategory] = useState<SupportCategory | "">("")
  const [body, setBody] = useState("")
  const [touched, setTouched] = useState(false)
  const issues = newRequestIssues({ subject, category, body })
  const shown = touched ? issues : null
  const reset = () => {
    setSubject("")
    setCategory("")
    setBody("")
    setTouched(false)
  }
  const submit = () => {
    setTouched(true)
    if (issues || category === "") {
      return
    }
    create.mutate(
      { subject: subject.trim(), category, body: body.trim() },
      {
        onSuccess: ({ request }) => {
          toast.success(t(`${S}.created`, { number: request.number }))
          reset()
          onOpenChange(false)
          onCreated(request)
        },
        onError: (failure) => {
          toast.error(errorText(t, failure))
        },
      }
    )
  }
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          reset()
        }
        onOpenChange(next)
      }}
      title={t(`${S}.new.title`)}
      description={t(`${S}.new.description`)}
      dirty={subject !== "" || category !== "" || body !== ""}
      saving={create.isPending}
      submitLabel={t(`${S}.new.submit`)}
      initialFocus="support-new-subject"
      onSubmit={submit}
    >
      <Field
        label={t(`${S}.new.subject`)}
        htmlFor="support-new-subject"
        error={shown?.subject ? t(`${S}.issues.${shown.subject}`) : undefined}
      >
        <Input
          id="support-new-subject"
          value={subject}
          maxLength={SUPPORT_SUBJECT_MAX}
          placeholder={t(`${S}.new.subjectPlaceholder`)}
          aria-invalid={Boolean(shown?.subject)}
          onChange={(event) => {
            setSubject(event.target.value)
          }}
        />
      </Field>
      <Field
        label={t(`${S}.new.category`)}
        htmlFor="support-new-category"
        error={shown?.category ? t(`${S}.issues.categoryRequired`) : undefined}
      >
        <Select
          value={category}
          onValueChange={(value) => {
            setCategory(value as SupportCategory)
          }}
        >
          <SelectTrigger
            id="support-new-category"
            className="w-full"
            aria-invalid={Boolean(shown?.category)}
          >
            <SelectValue placeholder={t(`${S}.new.categoryPlaceholder`)} />
          </SelectTrigger>
          <SelectContent>
            {SUPPORT_CATEGORIES.map((key) => (
              <SelectItem key={key} value={key}>
                {t(`${S}.categories.${key}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field
        label={t(`${S}.new.body`)}
        htmlFor="support-new-body"
        hint={t(`${S}.new.bodyHint`, { count: body.length, max: SUPPORT_BODY_MAX })}
        error={shown?.body ? t(`${S}.issues.${shown.body}`) : undefined}
      >
        <Textarea
          id="support-new-body"
          rows={7}
          value={body}
          maxLength={SUPPORT_BODY_MAX}
          placeholder={t(`${S}.new.bodyPlaceholder`)}
          aria-invalid={Boolean(shown?.body)}
          onChange={(event) => {
            setBody(event.target.value)
          }}
        />
      </Field>
    </FormDialog>
  )
}
