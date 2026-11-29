import type { JSONContent } from "@tiptap/react"
import { CheckCircle2, Loader2, Save } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { LeaveGuard } from "@qticaret/admin-ui/patterns/leave-guard"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { useCan } from "@/features/auth/api/staff"
import { sameDoc } from "@/features/content/editor/normalize"
import { RichEditor } from "@/features/content/editor/rich-editor"
import { useSaveLegalTranslation } from "@/features/legal/api"
import type { LegalKind, LegalLocale } from "@/features/legal/api"
import { errorText } from "@/lib/errors"

const E = "settings.legal.translation.editor"

/**
 * The text in another language (docs/24 E1): kept as a draft, or saved and
 * approved at once (asked first: the approved text is what shoppers read
 * and accept). "Vazgeç" drops the changes not saved.
 */
export function LegalTranslationEditor({
  kind,
  locale,
  stored,
  approved,
  onApprove,
}: {
  kind: LegalKind
  locale: LegalLocale
  stored: { title: string; body: JSONContent }
  /** Whether the stored text is the approved one. */
  approved: boolean
  /** Asks before approving; gets what to save. */
  onApprove: (text: { title: string; body: JSONContent }) => void
}) {
  const { t } = useTranslation()
  const can = useCan("legalTexts")
  const save = useSaveLegalTranslation(kind, locale)
  const [title, setTitle] = useState<string | null>(null)
  const [body, setBody] = useState<JSONContent | null>(null)
  const dirty =
    (title !== null && title !== stored.title) || (body !== null && !sameDoc(body, stored.body))
  const current = { title: (title ?? stored.title).trim(), body: body ?? stored.body }
  const reset = () => {
    setTitle(null)
    setBody(null)
  }
  return (
    <SectionCard
      title={t(`${E}.title`)}
      description={t(approved ? `${E}.approvedHint` : `${E}.draftHint`)}
    >
      <LeaveGuard when={dirty && !save.isPending} />
      <div className="flex flex-col gap-4">
        <Field label={t(`${E}.titleLabel`)} htmlFor="legal-translation-title">
          <Input
            id="legal-translation-title"
            placeholder={t(`${E}.titlePlaceholder`)}
            maxLength={200}
            disabled={!can}
            value={title ?? stored.title}
            onChange={(event) => {
              setTitle(event.target.value)
            }}
          />
        </Field>
        <div className="-mx-5">
          <RichEditor value={body ?? stored.body} onChange={setBody} label={t(`${E}.body`)} />
        </div>
        {can ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="cancel"
              disabled={!dirty || save.isPending}
              onClick={reset}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={save.isPending || current.title === ""}
              onClick={() => {
                save.mutate(
                  { ...current, translation_status: "draft" },
                  {
                    onSuccess: () => {
                      reset()
                      toast.success(t(`${E}.saved`))
                    },
                    onError: (failure) => toast.error(errorText(t, failure)),
                  }
                )
              }}
            >
              {save.isPending ? <Loader2 className="animate-spin" /> : <Save />}
              {t(`${E}.saveDraft`)}
            </Button>
            <Button
              type="button"
              disabled={save.isPending || current.title === "" || (approved && !dirty)}
              onClick={() => {
                onApprove(current)
              }}
            >
              <CheckCircle2 />
              {t(`${E}.saveApprove`)}
            </Button>
          </div>
        ) : null}
      </div>
    </SectionCard>
  )
}
