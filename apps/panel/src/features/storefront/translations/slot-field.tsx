import type { JSONContent } from "@tiptap/react"
import { useTranslation } from "react-i18next"
import { Input } from "@qticaret/admin-ui/ui/input"
import type { LayoutTextSlot } from "@/features/storefront/api/layout-texts"
import { DocField } from "@/features/storefront/editor/forms/doc-field"
import { isGiven, sourceLine } from "./text-slots"

const T = "storefront.translations"
// The Turkish shown as the reference: its start
const REFERENCE = 120

const EMPTY_DOC: JSONContent = { type: "doc", content: [{ type: "paragraph" }] }

/**
 * One text of a section in another language: the Turkish as the reference
 * (above, and as the placeholder), the field for the language's words, the
 * text's place in the section as a small technical term. A rich text opens
 * the content editor, as in Turkish.
 */
export function SlotField({
  id,
  slot,
  value,
  onChange,
}: {
  id: string
  slot: LayoutTextSlot
  value: unknown
  onChange: (value: unknown) => void
}) {
  const { t } = useTranslation()
  const source = sourceLine(slot)
  const shown = source.length > REFERENCE ? `${source.slice(0, REFERENCE)}…` : source
  const missing = slot.required && !isGiven(slot, value)
  const label = t(`${T}.fieldLabel`, { source: shown || slot.key })
  return (
    <div className="flex flex-col gap-1.5" data-slot-key={slot.key}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="min-w-0 text-[13px]">
          <span className="text-muted-foreground">{t(`${T}.source`)} </span>
          <span className="break-words">{shown || "—"}</span>
        </p>
        <code className="shrink-0 text-[11px] text-muted-foreground">{slot.key}</code>
      </div>
      {slot.kind === "doc" ? (
        <DocField
          id={id}
          label={label}
          body={value && typeof value === "object" ? (value as JSONContent) : EMPTY_DOC}
          onChange={onChange}
        />
      ) : (
        <Input
          id={id}
          aria-label={label}
          aria-invalid={missing || undefined}
          placeholder={source}
          inputMode={slot.kind === "url" ? "url" : undefined}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => {
            onChange(event.target.value)
          }}
        />
      )}
      {missing ? <p className="text-xs text-muted-foreground">{t(`${T}.required`)}</p> : null}
    </div>
  )
}
