import { THEME_PRESETS } from "@qticaret/types"
import { CP_APPEARANCE_DEFAULTS } from "@qticaret/types/control-plane"
import type { CpAppearanceSettings } from "@qticaret/types/control-plane"
import { Controller } from "react-hook-form"
import type { Control, UseFormSetValue } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { ToggleGroup, ToggleGroupItem } from "@qticaret/admin-ui/ui/toggle-group"

type ChoiceName = "radius" | "density" | "mode" | "sidebar" | "sidebar_mode" | "surface"

/** The control plane's own colour first, then the shop panel's starting points. */
const PRESETS = [
  { key: "violet", brand_color: CP_APPEARANCE_DEFAULTS.brand_color },
  ...THEME_PRESETS,
]

/**
 * One of the look's choices: its name and what it changes, then the options
 * side by side as one segmented control (the shop panel's, mirrored).
 */
export function ChoiceField<K extends ChoiceName>({
  name,
  control,
  options,
  disabled,
}: {
  name: K
  control: Control<CpAppearanceSettings>
  options: readonly CpAppearanceSettings[K][]
  disabled: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <span id={`${name}-label`} className="text-sm font-medium">
          {t(`appearance.${name}`)}
        </span>
        <span className="text-xs text-muted-foreground">{t(`appearance.${name}Hint`)}</span>
      </div>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <ToggleGroup
            type="single"
            variant="outline"
            aria-labelledby={`${name}-label`}
            value={field.value}
            disabled={disabled}
            onValueChange={(next) => {
              if (next) {
                field.onChange(next)
              }
            }}
            className="w-full"
          >
            {options.map((option) => (
              <ToggleGroupItem
                key={option}
                value={option}
                className="flex-1 px-3 text-[13px] data-[state=on]:bg-accent data-[state=on]:font-medium data-[state=on]:text-accent-foreground"
              >
                {t(`appearance.${name}Options.${option}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      />
    </div>
  )
}

/** The brand colour: a picker, its hex value, and the ready-made colours. */
export function BrandColorField({
  control,
  setValue,
  color,
  colorValid,
  adjusted,
  disabled,
}: {
  control: Control<CpAppearanceSettings>
  setValue: UseFormSetValue<CpAppearanceSettings>
  color: string
  colorValid: boolean
  adjusted: boolean
  disabled: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-4">
      <Controller
        control={control}
        name="brand_color"
        render={({ field, fieldState }) => (
          <div className="flex flex-col gap-2">
            <Label htmlFor="brand-color">{t("appearance.brandColor")}</Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label={t("appearance.brandColor")}
                value={colorValid ? field.value : "#000000"}
                disabled={disabled}
                onChange={(event) => {
                  field.onChange(event.target.value)
                }}
                className="size-9 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
              />
              <Input
                id="brand-color"
                placeholder={t("appearance.brandColorPlaceholder")}
                value={field.value}
                disabled={disabled}
                onChange={(event) => {
                  field.onChange(event.target.value.trim().toLowerCase())
                }}
                onBlur={field.onBlur}
                spellCheck={false}
                className="w-32 font-mono"
                aria-invalid={fieldState.error ? true : undefined}
              />
            </div>
            {fieldState.error?.message ? (
              <p className="text-xs text-destructive">{t(`errors.${fieldState.error.message}`)}</p>
            ) : null}
          </div>
        )}
      />
      {adjusted ? (
        <p className="rounded-md bg-warning/15 px-3 py-2 text-xs text-warning-foreground/90">
          {t("appearance.adjusted")}
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        <span className="text-xs text-muted-foreground">{t("appearance.presets")}</span>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              disabled={disabled}
              title={t(`appearance.preset.${preset.key}`)}
              aria-label={t(`appearance.preset.${preset.key}`)}
              aria-pressed={color === preset.brand_color}
              onClick={() => {
                setValue("brand_color", preset.brand_color, { shouldDirty: true })
              }}
              className="size-8 rounded-full border-2 border-transparent ring-offset-2 ring-offset-card aria-pressed:border-foreground disabled:cursor-not-allowed"
              style={{ backgroundColor: preset.brand_color }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
