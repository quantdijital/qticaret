import { useNavigate } from "@tanstack/react-router"
import { Loader2, SendHorizontal } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SUPPORT_BODY_MAX, SUPPORT_SUBJECT_MAX } from "@qticaret/types/control-plane"
import { useFileDrop } from "@qticaret/admin-ui/hooks/use-file-drop"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { CountedField } from "@qticaret/admin-ui/patterns/field-counter"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { AttachImagesButton, ImageDraftList } from "@qticaret/admin-ui/patterns/image-attachments"
import { LeaveGuard } from "@qticaret/admin-ui/patterns/leave-guard"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { Button } from "@qticaret/admin-ui/ui/button"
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
import type { SupportCategory } from "./api"
import { newRequestIssues } from "./issues"
import { SUPPORT_IMAGE_ACCEPT, useSupportImages } from "./use-support-images"

const S = "supportDesk"

/**
 * "Yeni talep" as a page of its own (owner, Settings › Destek › Yeni
 * talep): a subject, what it is about and the message, plain text, and up
 * to five images (picked, pasted into the message or dropped on the form). Sent,
 * the new request's own page opens in its place (the back button returns
 * to the list, not to an empty form).
 */
export function NewRequestPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const create = useCreateSupportRequest()
  const [subject, setSubject] = useState("")
  const [category, setCategory] = useState<SupportCategory | "">("")
  const [body, setBody] = useState("")
  const [touched, setTouched] = useState(false)
  const [created, setCreated] = useState<string | null>(null)
  const images = useSupportImages()
  const drop = useFileDrop(images.add, create.isPending)
  const issues = newRequestIssues({ subject, category, body })
  const shown = touched ? issues : null
  const dirty = subject !== "" || category !== "" || body !== "" || images.drafts.length > 0
  const imagesBusy = images.uploading || images.failed

  // Once the guard has let go of the sent form
  useEffect(() => {
    if (created) {
      void navigate({ to: "/settings/support/$id", params: { id: created }, replace: true })
    }
  }, [created, navigate])

  const submit = () => {
    setTouched(true)
    if (issues || category === "" || create.isPending || imagesBusy) {
      return
    }
    create.mutate(
      {
        subject: subject.trim(),
        category,
        body: body.trim(),
        ...(images.ids.length > 0 ? { attachment_ids: images.ids } : {}),
      },
      {
        onSuccess: ({ request }) => {
          toast.success(t(`${S}.created`, { number: request.number }))
          setCreated(request.id)
        },
        onError: (failure) => {
          toast.error(errorText(t, failure))
        },
      }
    )
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ to: "/settings/support", label: t(`${S}.title`) }}
        title={t(`${S}.new.title`)}
        description={t(`${S}.new.description`)}
      />
      <form
        noValidate
        aria-label={t(`${S}.new.title`)}
        {...drop.dropProps}
        className={cn(
          "flex flex-col gap-5 rounded-xl border bg-card p-5 shadow-card",
          drop.dragging && "outline-2 outline-offset-2 outline-primary outline-dashed"
        )}
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <div className="grid gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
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
        </div>
        <Field
          label={t(`${S}.new.body`)}
          htmlFor="support-new-body"
          hint={t(`${S}.new.bodyHint`)}
          error={shown?.body ? t(`${S}.issues.${shown.body}`) : undefined}
        >
          <CountedField count={body.length} max={SUPPORT_BODY_MAX}>
            <Textarea
              id="support-new-body"
              rows={8}
              value={body}
              maxLength={SUPPORT_BODY_MAX}
              placeholder={t(`${S}.new.bodyPlaceholder`)}
              aria-invalid={Boolean(shown?.body)}
              onPaste={drop.onPaste}
              onChange={(event) => {
                setBody(event.target.value)
              }}
            />
          </CountedField>
        </Field>
        <div className="flex flex-col gap-3">
          <ImageDraftList drafts={images.drafts} onRemove={images.remove} />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <AttachImagesButton
              accept={SUPPORT_IMAGE_ACCEPT}
              onFiles={images.add}
              disabled={create.isPending}
            />
            <p className="text-xs text-muted-foreground">{t(`${S}.images.hint`)}</p>
          </div>
        </div>
        <div className="flex justify-end border-t pt-4">
          <Button
            type="submit"
            disabled={create.isPending || imagesBusy}
            className="w-full sm:w-auto"
          >
            {create.isPending ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
            {t(`${S}.new.submit`)}
          </Button>
        </div>
      </form>
      <LeaveGuard when={dirty && created === null} />
    </div>
  )
}
