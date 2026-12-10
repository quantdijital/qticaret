import type { ReactNode } from "react"
import { RadioGroup, RadioGroupItem } from "@qticaret/admin-ui/ui/radio-group"
import { cn } from "@qticaret/admin-ui/lib/utils"

export interface Choice<T extends string> {
  value: T
  label: string
  hint: string
  /** Shown under the chosen one only (a picker, a number). */
  extra?: ReactNode
}

/** One of a few, each with its line of help; the chosen one may open its own field below it. */
export function ChoiceList<T extends string>({
  label,
  value,
  onChange,
  choices,
  disabled = false,
  className,
}: {
  /** The group's accessible name. */
  label: string
  value: T
  onChange: (next: T) => void
  choices: Choice<T>[]
  disabled?: boolean
  className?: string
}) {
  return (
    <RadioGroup
      value={value}
      onValueChange={(next) => {
        const found = choices.find((choice) => choice.value === next)
        if (found) {
          onChange(found.value)
        }
      }}
      aria-label={label}
      disabled={disabled}
      className={cn("grid gap-2", className)}
    >
      {choices.map((choice) => (
        <div
          key={choice.value}
          className="flex min-w-0 flex-col gap-2 rounded-md border px-3 py-2 transition-colors hover:border-primary/60 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent"
        >
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <RadioGroupItem value={choice.value} className="mt-0.5" />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">{choice.label}</span>
              <span className="text-xs text-muted-foreground">{choice.hint}</span>
            </span>
          </label>
          {choice.value === value && choice.extra ? (
            <div className="pl-6">{choice.extra}</div>
          ) : null}
        </div>
      ))}
    </RadioGroup>
  )
}
