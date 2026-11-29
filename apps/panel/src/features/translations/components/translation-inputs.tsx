import type { JSONContent } from "@tiptap/react"
import type { ReactNode } from "react"
import { useId } from "react"
import { useTranslation } from "react-i18next"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import { docText } from "@/features/content/doc-text"
import { RichEditor } from "@/features/content/editor/rich-editor"
import type { TranslationField } from "@/features/translations/screens"

const EMPTY_DOC: JSONContent = { type: "doc", content: [{ type: "paragraph" }] }

// The Turkish shown under a field: enough to translate from at a glance
const REFERENCE_LENGTH = 400

function referenceText(value: unknown): string {
  const text =
    typeof value === "string"
      ? value
      : typeof value === "object" && value !== null
        ? docText(value)
        : ""
  return text.length > REFERENCE_LENGTH ? `${text.slice(0, REFERENCE_LENGTH)}…` : text
}

/** The Turkish of a field, read only, under the language's input. */
export function TurkishReference({ value, id }: { value: unknown; id: string }) {
  const { t } = useTranslation()
  const text = referenceText(value)
  return (
    <p id={id} className="text-xs text-muted-foreground">
      <span className="font-medium">{t("translations.form.turkish")}</span>{" "}
      {text === "" ? t("translations.form.turkishEmpty") : text}
    </p>
  )
}

/** One translated field: its input in the language and the Turkish beneath it. */
export function TranslationFieldInput({
  field,
  value,
  reference,
  onChange,
}: {
  field: TranslationField
  value: unknown
  reference: unknown
  onChange: (value: unknown) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const label = t(`translations.fields.${field.key}`)
  const described = `${id}-tr`
  let input: ReactNode
  if (field.input === "doc" || field.input === "shortDoc") {
    input = (
      <div className="rounded-md border">
        <RichEditor
          value={(value as JSONContent | null) ?? EMPTY_DOC}
          onChange={onChange}
          label={label}
          media={field.media ?? false}
          short={field.input === "shortDoc"}
        />
      </div>
    )
  } else if (field.input === "text") {
    input = (
      <Textarea
        id={id}
        aria-describedby={described}
        placeholder={t("translations.form.example")}
        rows={3}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => {
          onChange(event.target.value)
        }}
      />
    )
  } else {
    input = (
      <Input
        id={id}
        aria-describedby={described}
        placeholder={t("translations.form.example")}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => {
          onChange(event.target.value)
        }}
      />
    )
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {input}
      <TurkishReference value={reference} id={described} />
    </div>
  )
}

/** "Onaylı" on by default: a person's save is published; off keeps it a draft (adr/0089 §4). */
export function ApprovedSwitch({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex flex-col gap-0.5">
        <Label htmlFor={id}>{t("translations.form.approved")}</Label>
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {t("translations.form.approvedHint")}
        </p>
      </div>
      <Switch
        id={id}
        aria-describedby={`${id}-hint`}
        checked={checked}
        onCheckedChange={onChange}
      />
    </div>
  )
}
