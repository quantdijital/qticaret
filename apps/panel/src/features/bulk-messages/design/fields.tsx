import type { ReactNode } from "react"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { Input } from "@qticaret/admin-ui/ui/input"
import { ToggleGroup, ToggleGroupItem } from "@qticaret/admin-ui/ui/toggle-group"

/** The small fields a block's settings are made of (docs/27 M3). */

export function Choice<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: V
  options: readonly { value: V; label: string }[]
  onChange: (next: V) => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        aria-label={label}
        value={value}
        onValueChange={(next) => {
          if (next) {
            onChange(next as V)
          }
        }}
        className="justify-start"
      >
        {options.map((option) => (
          <ToggleGroupItem key={option.value} value={option.value}>
            {option.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}

export function TextField({
  id,
  label,
  value,
  max,
  placeholder,
  hint,
  error,
  onChange,
}: {
  id: string
  label: string
  value: string
  max: number
  /** An example value (docs/18 §9): every text field shows one. */
  placeholder: string
  hint?: string | undefined
  error?: string | undefined
  onChange: (next: string) => void
}) {
  return (
    <Field label={label} htmlFor={id} hint={hint} error={error}>
      <Input
        id={id}
        value={value}
        maxLength={max}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        onChange={(event) => {
          onChange(event.target.value)
        }}
      />
    </Field>
  )
}

export const Note = ({ children }: { children: ReactNode }) => (
  <p className="text-[13px] text-muted-foreground">{children}</p>
)
