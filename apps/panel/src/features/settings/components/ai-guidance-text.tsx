import { useId } from "react"
import { useTranslation } from "react-i18next"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import { textLength } from "@/features/ai/api/guidance"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { CountedField } from "@qticaret/admin-ui/patterns/field-counter"

/**
 * A text of the writing guidance with its counter in its frame, as the server
 * counts (characters); over the limit the counter turns red, a line says so,
 * and the save waits (`overLimit`). One line or several (`rows`).
 */
export function GuidanceText({
  label,
  value,
  max,
  rows,
  placeholder,
  hint,
  disabled,
  onChange,
}: {
  label: string
  value: string
  max: number
  /** Several lines; left out: one line. */
  rows?: number
  placeholder?: string
  hint?: string
  disabled: boolean
  onChange: (next: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const hintId = `${id}-hint`
  const count = textLength(value)
  const over = count > max
  const common = {
    id,
    value,
    disabled,
    "aria-invalid": over || undefined,
    "aria-describedby": over || hint ? hintId : undefined,
    onChange: (event: { target: { value: string } }) => {
      onChange(event.target.value)
    },
  }
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <CountedField count={count} max={max}>
        {rows ? (
          <Textarea rows={rows} placeholder={placeholder} {...common} />
        ) : (
          <Input placeholder={placeholder} {...common} />
        )}
      </CountedField>
      {over || hint ? (
        <p
          id={hintId}
          className={cn("-mt-0.5 text-xs text-muted-foreground", over && "text-destructive-text")}
        >
          {over ? t("ai.guidance.tooLong", { max }) : hint}
        </p>
      ) : null}
    </div>
  )
}
